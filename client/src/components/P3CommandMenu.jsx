import React from 'react';
import { X } from 'lucide-react';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

const ITEMS = [
  { id: 'home', label: 'INÍCIO' },
  { id: 'search', label: 'PESQUISAR' },
  { id: 'all', label: 'MÚSICAS' },
];

export default function P3CommandMenu({ open, activeId, onSelect, onClose }) {
  if (!open) return null;

  return (
    <div className="dh-p3-menu" onClick={onClose}>
      <div className="dh-p3-menu-bg" />

      <button
        className="dh-circle-btn"
        style={{ position: 'absolute', top: 'calc(14px + var(--safe-top))', right: 18, zIndex: 10 }}
        onClick={onClose}
      >
        <X size={20} />
      </button>

      <div className="dh-p3-menu-stack" onClick={(e) => e.stopPropagation()}>
        {ITEMS.map((item) => (
          <button
            key={item.id}
            className={`dh-p3-menu-btn ${activeId === item.id ? 'active' : ''}`}
            onMouseEnter={() => playP3Tick()}
            onClick={() => {
              playP3Confirm();
              onSelect(item.id);
              onClose();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
