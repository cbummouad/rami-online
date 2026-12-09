import React from 'react';
import type { Card } from '../types';

const SUIT_SYMBOL: Record<string, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
};

const RANK_LABEL: Record<number, string> = {
  1: 'A',
  11: 'J',
  12: 'Q',
  13: 'K',
};

interface PlayingCardProps {
  card: Card;
  selected?: boolean;
  staged?: boolean;
  highlighted?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  onClick?: () => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  badge?: string;
}

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  selected = false,
  staged = false,
  highlighted = false,
  size = 'md',
  onClick,
  draggable = false,
  onDragStart,
  onDragOver,
  onDrop,
  badge,
}) => {
  const isRed = card.suit === 'H' || card.suit === 'D';
  const rankText = card.isJoker ? '★' : RANK_LABEL[card.rank] || String(card.rank);
  const suitSymbol = card.isJoker ? 'JOKER' : SUIT_SYMBOL[card.suit] || '';

  const repLabel =
    card.isJoker && card.representedRank && card.representedSuit
      ? `${RANK_LABEL[card.representedRank] || card.representedRank}${SUIT_SYMBOL[card.representedSuit] || ''}`
      : null;

  const interactive = Boolean(onClick || draggable);
  const Tag = interactive ? 'button' : 'div';
  const className = [
    'rami-card',
    `rami-card--${size}`,
    card.isJoker ? 'rami-card--joker' : isRed ? 'rami-card--red' : 'rami-card--black',
    selected ? 'is-selected' : '',
    staged ? 'is-staged' : '',
    highlighted ? 'is-highlighted' : '',
    onClick ? 'is-clickable' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const title = card.isJoker
    ? repLabel
      ? `Joker representing ${repLabel}`
      : 'Joker (Wildcard)'
    : `${rankText}${suitSymbol}`;

  return (
    <Tag
      {...(interactive ? { type: 'button' as const } : {})}
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={className}
      title={title}
    >
      {badge && <span className="rami-card__badge">{badge}</span>}
      <div className="rami-card__corner rami-card__corner--tl">
        <span className="rami-card__rank">{rankText}</span>
        {!card.isJoker && <span className="rami-card__suit-sm">{suitSymbol}</span>}
      </div>

      <div className="rami-card__center">
        {card.isJoker ? (
          <div className="rami-card__joker-emblem">
            <span>★</span>
            <small>{repLabel || 'JOKER'}</small>
          </div>
        ) : (
          <span className="rami-card__suit-lg">{suitSymbol}</span>
        )}
      </div>

      <div className="rami-card__corner rami-card__corner--br">
        <span className="rami-card__rank">{rankText}</span>
        {!card.isJoker && <span className="rami-card__suit-sm">{suitSymbol}</span>}
      </div>
    </Tag>
  );
};

export const CardBack: React.FC<{ size?: 'xs' | 'sm' | 'md'; count?: number }> = ({
  size = 'sm',
  count,
}) => (
  <div className={`rami-card-back rami-card--${size}`}>
    <div className="rami-card-back__pattern" />
    {typeof count === 'number' && <span className="rami-card-back__count">{count}</span>}
  </div>
);
