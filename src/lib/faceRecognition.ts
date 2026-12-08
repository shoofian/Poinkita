'use client';

import type { Member } from './store';

type FaceApiModule = typeof import('@vladmandic/face-api');

let faceApiInstance: FaceApiModule | null = null;
let modelsLoadPromise: Promise<void> | null = null;
let modelsLoaded = false;

export interface FacePoint {
    x: number;
    y: number;
}

export interface FaceLivenessMetrics {
    yawRatio: number;
    pitchRatio: number;
    ear: number;
    mar: number;
}

export interface FaceDetectionResult {
    descriptor: number[];
    box: { x: number; y: number; width: number; height: number };
    score: number;
    ear: number;
    leftEye: FacePoint[];
    rightEye: FacePoint[];
    liveness: FaceLivenessMetrics;
}

export interface FaceMatchResult {
    member: Member;
    distance: number;
    confidence: number;
    ambiguous?: boolean;
}

async function getFaceApi(): Promise<FaceApiModule> {
    if (typeof window === 'undefined') {
        throw new Error('Face recognition only runs in browser');
    }
    if (!faceApiInstance) {
        faceApiInstance = await import('@vladmandic/face-api');
    }
    return faceApiInstance;
}

export function areFaceModelsLoaded(): boolean {
    return modelsLoaded;
}

export async function loadFaceModels(): Promise<void> {
    if (modelsLoaded) return;
    if (modelsLoadPromise) return modelsLoadPromise;

    modelsLoadPromise = (async () => {
        const faceapi = await getFaceApi();
        const MODEL_URL = '/models';
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
            faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
            faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);
        modelsLoaded = true;
    })().catch((err) => {
        modelsLoadPromise = null;
        modelsLoaded = false;
        throw err;
    });

    return modelsLoadPromise;
}

function pointDistance(a: FacePoint, b: FacePoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function computeSingleEyeEAR(eye: FacePoint[]): number {
    if (eye.length < 6) return 0.3;
    const vertical1 = pointDistance(eye[1], eye[5]);
    const vertical2 = pointDistance(eye[2], eye[4]);
    const horizontal = pointDistance(eye[0], eye[3]);
    if (horizontal === 0) return 0.3;
    return (vertical1 + vertical2) / (2 * horizontal);
}

function averagePoint(points: FacePoint[]): FacePoint {
    if (points.length === 0) return { x: 0, y: 0 };
    let sumX = 0;
    let sumY = 0;
    for (const p of points) {
        sumX += p.x;
        sumY += p.y;
    }
    return { x: sumX / points.length, y: sumY / points.length };
}

function computeMouthMAR(mouth: FacePoint[]): number {
    // 68-landmark mouth has 20 points (indices 0..19): 0 & 6 are outer corners; 13..19 inner lips
    if (mouth.length < 19) return 0.1;
    const width = pointDistance(mouth[0], mouth[6]);
    if (width === 0) return 0.1;
    const v1 = pointDistance(mouth[13], mouth[19]);
    const v2 = pointDistance(mouth[14], mouth[18]);
    const v3 = pointDistance(mouth[15], mouth[17]);
    return (v1 + v2 + v3) / (3 * width);
}

function mapDetectionResult(detection: any): FaceDetectionResult {
    const leftEye: FacePoint[] = detection.landmarks.getLeftEye().map((p: any) => ({ x: p.x, y: p.y }));
    const rightEye: FacePoint[] = detection.landmarks.getRightEye().map((p: any) => ({ x: p.x, y: p.y }));
    const nose: FacePoint[] = detection.landmarks.getNose().map((p: any) => ({ x: p.x, y: p.y }));
    const mouth: FacePoint[] = detection.landmarks.getMouth().map((p: any) => ({ x: p.x, y: p.y }));

    const ear = (computeSingleEyeEAR(leftEye) + computeSingleEyeEAR(rightEye)) / 2;
    const mar = computeMouthMAR(mouth);

    const leftEyeCenter = averagePoint(leftEye);
    const rightEyeCenter = averagePoint(rightEye);
    const eyeMidX = (leftEyeCenter.x + rightEyeCenter.x) / 2;
    const eyeMidY = (leftEyeCenter.y + rightEyeCenter.y) / 2;
    const interOcularDist = Math.max(1, pointDistance(leftEyeCenter, rightEyeCenter));

    const noseTip = nose[3] || averagePoint(nose);
    const mouthCenter = averagePoint(mouth);
    const faceVerticalSpan = Math.max(1, mouthCenter.y - eyeMidY);

    const yawRatio = (noseTip.x - eyeMidX) / interOcularDist;
    const pitchRatio = (noseTip.y - eyeMidY) / faceVerticalSpan;

    return {
        descriptor: Array.from(detection.descriptor),
        box: {
            x: detection.detection.box.x,
            y: detection.detection.box.y,
            width: detection.detection.box.width,
            height: detection.detection.box.height,
        },
        score: detection.detection.score,
        ear,
        leftEye,
        rightEye,
        liveness: {
            yawRatio,
            pitchRatio,
            ear,
            mar,
        },
    };
}

export async function detectSingleFace(
    input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    options: { inputSize?: number; scoreThreshold?: number } = {}
): Promise<FaceDetectionResult | null> {
    await loadFaceModels();
    const faceapi = await getFaceApi();

    const detectorOptions = new faceapi.TinyFaceDetectorOptions({
        inputSize: options.inputSize ?? 320,
        scoreThreshold: options.scoreThreshold ?? 0.5,
    });

    const detection = await faceapi
        .detectSingleFace(input, detectorOptions)
        .withFaceLandmarks()
        .withFaceDescriptor();

    if (!detection) return null;
    return mapDetectionResult(detection);
}

export async function detectAllFaces(
    input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    options: { inputSize?: number; scoreThreshold?: number } = {}
): Promise<FaceDetectionResult[]> {
    await loadFaceModels();
    const faceapi = await getFaceApi();

    const detectorOptions = new faceapi.TinyFaceDetectorOptions({
        inputSize: options.inputSize ?? 416,
        scoreThreshold: options.scoreThreshold ?? 0.48,
    });

    const detections = await faceapi
        .detectAllFaces(input, detectorOptions)
        .withFaceLandmarks()
        .withFaceDescriptors();

    return detections.map(mapDetectionResult);
}

export function euclideanDistance(a: number[], b: number[]): number {
    if (a.length !== b.length) return Number.POSITIVE_INFINITY;
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
        const diff = a[i] - b[i];
        sum += diff * diff;
    }
    return Math.sqrt(sum);
}

export function matchFaceDescriptor(
    queryDescriptor: number[],
    members: Member[],
    threshold = 0.48
): FaceMatchResult | null {
    let bestMatch: Member | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    let secondBestDistance = Number.POSITIVE_INFINITY;

    for (const member of members) {
        if (!Array.isArray(member.faceDescriptor) || member.faceDescriptor.length !== 128) {
            continue;
        }
        const dist = euclideanDistance(queryDescriptor, member.faceDescriptor);
        if (dist < bestDistance) {
            secondBestDistance = bestDistance;
            bestDistance = dist;
            bestMatch = member;
        } else if (dist < secondBestDistance) {
            secondBestDistance = dist;
        }
    }

    if (!bestMatch || bestDistance > threshold) {
        return null;
    }

    // Prevent false attribution for twins or visually close faces
    const ambiguous = secondBestDistance <= 0.52 && (secondBestDistance - bestDistance) < 0.04;
    const confidence = Math.max(0, Math.min(100, Math.round((1 - bestDistance / 0.8) * 100)));
    return {
        member: bestMatch,
        distance: bestDistance,
        confidence,
        ambiguous,
    };
}

export function captureVideoFrame(
    video: HTMLVideoElement,
    maxWidth = 360,
    quality = 0.55
): string | null {
    if (!video.videoWidth || !video.videoHeight) return null;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
}
