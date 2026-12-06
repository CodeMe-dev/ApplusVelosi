import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { APPLUS_MAIN_SITE_URL } from '../lib/api';

interface PublicHeaderProps {
  onOpenHrPortal: () => void;
  isHrSignedIn: boolean;
}

export function PublicHeader({ onOpenHrPortal, isHrSignedIn }: PublicHeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E2E6EC]">
      <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          className="font-display text-lg font-extrabold tracking-tight text-[#111315] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF6900]"
        >
          Applus<span className="text-[#FF6900]">+</span> Recruitment
        </a>

        {/* Zone 2: 4 clean single-line text nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#3A424D]"
        >
          <a
            href="#roles"
            className="hover:text-[#111315] hover:underline underline-offset-4 decoration-[#FF6900] decoration-2 transition-colors whitespace-nowrap shrink-0"
          >
            Open Roles
          </a>
          <a
            href="#divisions"
            className="hover:text-[#111315] hover:underline underline-offset-4 decoration-[#FF6900] decoration-2 transition-colors whitespace-nowrap shrink-0"
          >
            Divisions
          </a>
          <a
            href="#track"
            className="hover:text-[#111315] hover:underline underline-offset-4 decoration-[#FF6900] decoration-2 transition-colors whitespace-nowrap shrink-0"
          >
            Track Application
          </a>
          <a
            href={APPLUS_MAIN_SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#111315] hover:underline underline-offset-4 decoration-[#FF6900] decoration-2 transition-colors whitespace-nowrap shrink-0"
          >
            Applus+ Global
          </a>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenHrPortal}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#111315] hover:bg-[#242930] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF6900]"
          >
            {isHrSignedIn ? 'HR Dashboard' : 'HR Portal'}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            className="md:hidden p-2 text-[#111315] hover:bg-[#F1F3F6] rounded-lg transition-colors cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden bg-white border-t border-[#E2E6EC] px-6 py-4 flex flex-col gap-3 text-sm font-medium text-[#3A424D]"
        >
          <a
            href="#roles"
            onClick={() => setMobileOpen(false)}
            className="py-1.5 hover:text-[#111315]"
          >
            Open Roles
          </a>
          <a
            href="#divisions"
            onClick={() => setMobileOpen(false)}
            className="py-1.5 hover:text-[#111315]"
          >
            Divisions
          </a>
          <a
            href="#track"
            onClick={() => setMobileOpen(false)}
            className="py-1.5 hover:text-[#111315]"
          >
            Track Application
          </a>
          <a
            href={APPLUS_MAIN_SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMobileOpen(false)}
            className="py-1.5 hover:text-[#111315]"
          >
            Applus+ Global
          </a>
        </nav>
      )}
    </header>
  );
}
