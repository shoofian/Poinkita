'use client';

import React from 'react';
import styles from './CraftedCredit.module.css';

interface CraftedCreditProps {
  name?: string;
  compact?: boolean;
  staticRender?: boolean;
  className?: string;
}

export const CraftedCredit: React.FC<CraftedCreditProps> = ({
  name = 'NIAL',
  compact = false,
  staticRender = false,
  className = '',
}) => {
  return (
    <span
      className={[
        styles.credit,
        compact ? styles.compact : '',
        staticRender ? styles.staticRender : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={`Crafted by ${name}`}
    >
      <span className={styles.prefix}>Crafted by</span>
      <span className={styles.brand}>{name}</span>
      <span className={styles.sparkle} aria-hidden="true">
        ✦
      </span>
    </span>
  );
};
