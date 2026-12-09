'use client';

import React, { useState } from 'react';
import { useStore } from '@/lib/context/StoreContext';
import { Pin, SlidersHorizontal, X } from 'lucide-react';

interface PinnedClassSelectorProps {
    divisions: string[];
    selectedDivision: string;
    onSelectDivision: (division: string) => void;
    compact?: boolean;
}

export const PinnedClassSelector: React.FC<PinnedClassSelectorProps> = ({
    divisions,
    selectedDivision,
    onSelectDivision,
    compact = false,
}) => {
    const { pinnedDivisions, togglePinnedDivision, setPinnedDivisions } = useStore();
    const [isEditingPins, setIsEditingPins] = useState(false);

    if (divisions.length === 0) return null;

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                padding: compact ? '0.6rem 0.8rem' : '0.75rem 1rem',
                borderRadius: '12px',
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            color: 'var(--color-primary)',
                        }}
                    >
                        <Pin size={13} /> Kelas Binaan:
                    </span>

                    <button
                        type="button"
                        onClick={() => onSelectDivision('')}
                        style={{
                            padding: '0.26rem 0.65rem',
                            borderRadius: '9999px',
                            border: '1px solid var(--color-border)',
                            background: selectedDivision === '' ? 'var(--color-primary)' : 'var(--color-bg-subtle)',
                            color: selectedDivision === '' ? '#fff' : 'var(--color-text-secondary)',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                        }}
                    >
                        Semua ({divisions.length})
                    </button>

                    {pinnedDivisions.length === 0 ? (
                        <span style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>
                            Belum ada kelas dipin — klik Atur Pin untuk akses 1-ketuk.
                        </span>
                    ) : (
                        pinnedDivisions.map((div) => {
                            const active = selectedDivision === div;
                            return (
                                <button
                                    key={`pinned-${div}`}
                                    type="button"
                                    onClick={() => onSelectDivision(active ? '' : div)}
                                    style={{
                                        padding: '0.26rem 0.68rem',
                                        borderRadius: '9999px',
                                        border: active ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                                        background: active ? 'var(--color-primary)' : 'var(--color-primary-light)',
                                        color: active ? '#fff' : 'var(--color-primary)',
                                        fontSize: '0.76rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    {div}
                                </button>
                            );
                        })
                    )}
                </div>

                <button
                    type="button"
                    onClick={() => setIsEditingPins((v) => !v)}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.28rem 0.6rem',
                        borderRadius: '8px',
                        border: '1px solid var(--color-border)',
                        background: 'var(--color-bg-subtle)',
                        color: 'var(--color-text-secondary)',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                    }}
                >
                    {isEditingPins ? <X size={12} /> : <SlidersHorizontal size={12} />}
                    {isEditingPins ? 'Selesai' : 'Atur Pin'}
                </button>
            </div>

            {isEditingPins && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', paddingTop: '0.45rem', borderTop: '1px dashed var(--color-border)' }}>
                    {divisions.map((div) => {
                        const isPinned = pinnedDivisions.includes(div);
                        return (
                            <button
                                key={`edit-pin-${div}`}
                                type="button"
                                onClick={() => togglePinnedDivision(div)}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    padding: '0.25rem 0.6rem',
                                    borderRadius: '8px',
                                    border: isPinned ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                                    background: isPinned ? 'var(--color-primary-light)' : 'var(--color-surface)',
                                    color: isPinned ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                                    fontSize: '0.75rem',
                                    fontWeight: isPinned ? 700 : 500,
                                    cursor: 'pointer',
                                }}
                            >
                                <Pin size={11} /> {div} {isPinned ? '✓' : '+'}
                            </button>
                        );
                    })}
                    {pinnedDivisions.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setPinnedDivisions([])}
                            style={{
                                padding: '0.25rem 0.55rem',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--color-danger)',
                                fontSize: '0.74rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            Reset Pin
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};
