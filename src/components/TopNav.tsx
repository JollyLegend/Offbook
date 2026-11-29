import React from 'react';
import { Plus } from 'lucide-react';

export type AppView = 'library' | 'campaign' | 'rehearse' | 'progress' | 'workshop';

interface TopNavProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onNewScript: () => void;
  hasActiveProject: boolean;
}

const NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'library', label: 'Library' },
  { id: 'campaign', label: 'Campaign' },
  { id: 'rehearse', label: 'Rehearse' },
  { id: 'progress', label: 'Progress' },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeView,
  onNavigate,
  onNewScript,
  hasActiveProject,
}) => {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0C0D10]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('library')}
          className="font-display text-xl font-semibold tracking-tight text-[#F3EFE6] transition-opacity hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
        >
          OFFBOOK
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary" className="flex items-center gap-5 sm:gap-7 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeView === item.id ||
              (activeView === 'workshop' && item.id === 'library');
            const disabled = (item.id === 'campaign' || item.id === 'rehearse') && !hasActiveProject;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => onNavigate(item.id)}
                className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                  isActive
                    ? 'text-[#F3EFE6]'
                    : 'text-[#9CA3AF] hover:text-[#F3EFE6]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-emerald-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onNewScript}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#08120E] transition-colors hover:bg-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Script</span>
          </button>
        </div>
      </div>
    </header>
  );
};
