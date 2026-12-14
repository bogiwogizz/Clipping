import {
  CalendarClock,
  Film,
  FolderUp,
  Plus,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { WorkspaceTab } from '../types';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  clipCount: number;
  bulkQueuedCount: number;
  scheduledCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  clipCount,
  bulkQueuedCount,
  scheduledCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof Sparkles;
    count?: number;
  }> = [
    { id: 'create', label: 'Create', icon: Sparkles },
    { id: 'studio', label: 'Clip Studio', icon: SlidersHorizontal },
    { id: 'bulk', label: 'Bulk Upload', icon: FolderUp, count: bulkQueuedCount },
    { id: 'scheduler', label: 'Scheduler', icon: CalendarClock, count: scheduledCount },
    { id: 'library', label: 'Clip Library', icon: Film, count: clipCount },
  ];

  const handleNavClick = (tab: WorkspaceTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-[#E6E3DD]">
      <div className="flex items-center justify-between px-5 h-16 border-b border-[#EFECE7]">
        <button
          type="button"
          onClick={() => handleNavClick('create')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#141413] text-white">
            <Scissors className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="font-[var(--font-display)] text-[17px] font-bold tracking-tight text-[#141413]">
            Cutline
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#6B6862] hover:bg-[#F4F2EE] hover:text-[#141413]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-4">
        <button
          type="button"
          onClick={() => handleNavClick('create')}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#2B2A28] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New generation</span>
        </button>
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 px-3 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#F4F2EE] text-[#141413]'
                  : 'text-[#6B6862] hover:bg-[#FAF9F7] hover:text-[#141413]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#EA580C]' : 'text-[#8C877F]'
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="font-mono text-xs tabular-nums text-[#8C877F]">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[#EFECE7] px-5 py-4">
        <p className="text-xs font-medium text-[#141413]">Creator Workspace</p>
        <p className="mt-0.5 text-xs text-[#6B6862] tabular-nums">
          {clipCount} clips · {scheduledCount} queued
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[240px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#141413]/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[85vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
