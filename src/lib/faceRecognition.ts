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

export interface FaceDetectionResult {
    descriptor: number[];
    box: { x: number; y: number; width: number; height: number };
    score: number;
    ear: number;
    leftEye: FacePoint[];
    rightEye: FacePoint[];
}

export interface FaceMatchResult {
    member: Member;
    distance: number;
    confidence: number;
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

    const leftEye = detection.landmarks.getLeftEye().map((p) => ({ x: p.x, y: p.y }));
    const rightEye = detection.landmarks.getRightEye().map((p) => ({ x: p.x, y: p.y }));
    const ear = (computeSingleEyeEAR(leftEye) + computeSingleEyeEAR(rightEye)) / 2;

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
    };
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

    return detections.map((detection) => {
        const leftEye = detection.landmarks.getLeftEye().map((p) => ({ x: p.x, y: p.y }));
        const rightEye = detection.landmarks.getRightEye().map((p) => ({ x: p.x, y: p.y }));
        const ear = (computeSingleEyeEAR(leftEye) + computeSingleEyeEAR(rightEye)) / 2;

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
        };
    });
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

    for (const member of members) {
        if (!Array.isArray(member.faceDescriptor) || member.faceDescriptor.length !== 128) {
            continue;
        }
        const dist = euclideanDistance(queryDescriptor, member.faceDescriptor);
        if (dist < bestDistance) {
            bestDistance = dist;
            bestMatch = member;
        }
    }

    if (!bestMatch || bestDistance > threshold) {
        return null;
    }

    const confidence = Math.max(0, Math.min(100, Math.round((1 - bestDistance / 0.8) * 100)));
    return {
        member: bestMatch,
        distance: bestDistance,
        confidence,
    };
}

export function captureVideoFrame(
    video: HTMLVideoElement,
    maxWidth = 480,
    quality = 0.65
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
