import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, Search, SlidersHorizontal } from 'lucide-react';
import {
  APPLUS_MAIN_SITE_URL,
  fetchPublicJobs,
  formatShortDate,
  IMAGE_ASSETS,
} from '../lib/api';
import { DIVISIONS, type Division, type JobPosting } from '../types/recruitment';
import { ApplicationTracker } from './ApplicationTracker';
import { PublicHeader } from './PublicHeader';
import { ResilientImage } from './ResilientImage';
import { RoleDetailModal } from './RoleDetailModal';

interface PublicCareersViewProps {
  onOpenHrPortal: () => void;
  isHrSignedIn: boolean;
}

export function PublicCareersView({
  onOpenHrPortal,
  isHrSignedIn,
}: PublicCareersViewProps) {
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [divisionCounts, setDivisionCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDivision, setSelectedDivision] = useState<string>('All');
  const [selectedWorkMode, setSelectedWorkMode] = useState<string>('All');
  const [selectedJob, setSelectedJob] = useState<JobPosting | null>(null);

  const [trackedRef, setTrackedRef] = useState<{ code: string; email: string } | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPublicJobs({
        q: searchQuery.trim() || undefined,
        division: selectedDivision,
        workMode: selectedWorkMode,
      });
      setJobs(data.jobs);
      setDivisionCounts(data.divisionCounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load open requisitions.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedDivision, selectedWorkMode]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadJobs();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadJobs]);

  function handleSelectDivisionFromBento(division: Division) {
    setSelectedDivision(division);
    const el = document.getElementById('roles');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function handleApplicationSubmitted(referenceCode: string, email: string) {
    setSelectedJob(null);
    setTrackedRef({ code: referenceCode, email });
    setTimeout(() => {
      const el = document.getElementById('track');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
  }

  const totalOpenRoles = Object.values(divisionCounts).reduce((sum, n) => sum + n, 0);

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#111315]">
      <PublicHeader onOpenHrPortal={onOpenHrPortal} isHrSignedIn={isHrSignedIn} />

      <main className="flex-1">
        {/* Hero Section: Balanced 2-Column Split */}
        <section className="bg-white border-b border-[#E2E6EC]">
          <div className="max-w-[1280px] mx-auto px-6 py-14 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold text-[#FF6900]">
                  Applus+ Global Careers · Together beyond standards
                </p>
                <h1 className="font-display text-[clamp(2.25rem,4vw,3.4rem)] font-extrabold tracking-tight text-[#111315] leading-[1.08] mt-3 [text-wrap:balance]">
                  Engineering careers that set global safety standards.
                </h1>
                <p className="text-base text-[#4A5360] mt-5 leading-relaxed max-w-[56ch]">
                  Join accredited inspection engineers, aerospace testing specialists, and digital
                  builders operating across Applus+ laboratories, proving grounds, and energy sites.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-5">
                  <a
                    href="#roles"
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF6900]"
                  >
                    Explore Open Roles
                    <ArrowRight className="w-4 h-4" />
                  </a>
                  <a
                    href="#track"
                    className="text-sm font-semibold text-[#111315] hover:text-[#FF6900] underline underline-offset-4 decoration-[#D4DAE3] hover:decoration-[#FF6900] transition-colors whitespace-nowrap shrink-0"
                  >
                    Track Existing Application
                  </a>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="aspect-[16/10] lg:aspect-auto lg:h-full min-h-[300px] rounded-xl overflow-hidden border border-[#E2E6EC] bg-[#111315]">
                  <ResilientImage
                    src={IMAGE_ASSETS.hero}
                    alt="Applus+ inspection engineers reviewing structural aerospace blueprints inside a testing facility"
                    fallbackLabel="Applus+ Global Inspection & Testing"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Full-width 4-Column Proof Strip */}
          <div className="border-t border-[#E2E6EC] bg-[#F7F8FA]">
            <div className="max-w-[1280px] mx-auto px-6 py-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <p className="font-display text-2xl font-extrabold text-[#111315] tabular-nums">
                  65+ Countries
                </p>
                <p className="text-xs text-[#5B6472] mt-1">
                  Global testing, inspection, and certification footprint
                </p>
              </div>
              <div>
                <p className="font-display text-2xl font-extrabold text-[#111315] tabular-nums">
                  26,000+ Specialists
                </p>
                <p className="text-xs text-[#5B6472] mt-1">
                  Engineers, technicians, and accredited lab scientists
                </p>
              </div>
              <div>
                <p className="font-display text-2xl font-extrabold text-[#111315] tabular-nums">
                  {totalOpenRoles} Open Roles
                </p>
                <p className="text-xs text-[#5B6472] mt-1">
                  Live requisitions synced to this local recruitment server
                </p>
              </div>
              <div>
                <p className="font-display text-2xl font-extrabold text-[#111315] tabular-nums">
                  ISO / IEC Accredited
                </p>
                <p className="text-xs text-[#5B6472] mt-1">
                  Independent technical assurance across regulated sectors
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Divisions Asymmetric Bento Grid */}
        <section id="divisions" className="py-20">
          <div className="max-w-[1280px] mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <p className="text-xs font-semibold text-[#FF6900]">Operating Divisions</p>
                <h2 className="font-display text-3xl font-bold tracking-tight text-[#111315] mt-2 [text-wrap:balance]">
                  Four technical divisions, one quality culture
                </h2>
              </div>
              <p className="text-sm text-[#4A5360] max-w-md">
                Select any division below to filter active requisitions by technical discipline.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* 01. Energy & Industry */}
              <button
                type="button"
                onClick={() => handleSelectDivisionFromBento('Energy & Industry')}
                className="lg:col-span-7 group text-left bg-white border border-[#E2E6EC] hover:border-[#111315] rounded-xl overflow-hidden transition-colors cursor-pointer flex flex-col"
              >
                <div className="aspect-[16/9] w-full overflow-hidden bg-[#1C2127]">
                  <ResilientImage
                    src={IMAGE_ASSETS.energy}
                    alt="Non-destructive structural inspection engineer at wind energy facility"
                    fallbackLabel="Energy & Industry"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-mono text-[#5B6472] tabular-nums">
                      01 · {divisionCounts['Energy & Industry'] ?? 0} Open Requisitions
                    </p>
                    <h3 className="font-display text-xl font-bold text-[#111315] mt-1.5 group-hover:text-[#FF6900] transition-colors">
                      Energy & Industry
                    </h3>
                    <p className="text-sm text-[#4A5360] mt-2 leading-relaxed">
                      Asset integrity, non-destructive testing, renewable power engineering, and
                      statutory vendor surveillance for energy transition infrastructure.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111315] mt-5">
                    View Energy & Industry roles
                    <ArrowRight className="w-3.5 h-3.5 text-[#FF6900]" />
                  </span>
                </div>
              </button>

              {/* 02. Laboratories */}
              <button
                type="button"
                onClick={() => handleSelectDivisionFromBento('Laboratories')}
                className="lg:col-span-5 group text-left bg-white border border-[#E2E6EC] hover:border-[#111315] rounded-xl overflow-hidden transition-colors cursor-pointer flex flex-col"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#1C2127]">
                  <ResilientImage
                    src={IMAGE_ASSETS.laboratories}
                    alt="Materials and aerospace calibration laboratory"
                    fallbackLabel="Applus+ Laboratories"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-mono text-[#5B6472] tabular-nums">
                      02 · {divisionCounts['Laboratories'] ?? 0} Open Requisitions
                    </p>
                    <h3 className="font-display text-xl font-bold text-[#111315] mt-1.5 group-hover:text-[#FF6900] transition-colors">
                      Laboratories
                    </h3>
                    <p className="text-sm text-[#4A5360] mt-2 leading-relaxed">
                      Aerospace composite qualification, EMC, fire safety, and Common Criteria
                      cybersecurity hardware evaluation labs.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111315] mt-5">
                    View Laboratories roles
                    <ArrowRight className="w-3.5 h-3.5 text-[#FF6900]" />
                  </span>
                </div>
              </button>

              {/* 03. IDIADA & Automotive */}
              <button
                type="button"
                onClick={() => handleSelectDivisionFromBento('IDIADA')}
                className="lg:col-span-5 group text-left bg-white border border-[#E2E6EC] hover:border-[#111315] rounded-xl overflow-hidden transition-colors cursor-pointer flex flex-col"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#1C2127]">
                  <ResilientImage
                    src={IMAGE_ASSETS.automotive}
                    alt="Electric vehicle undergoing aerodynamic and active safety validation in test chamber"
                    fallbackLabel="IDIADA & Automotive"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-mono text-[#5B6472] tabular-nums">
                      03 · {(divisionCounts['IDIADA'] ?? 0) + (divisionCounts['Automotive'] ?? 0)}{' '}
                      Open Requisitions
                    </p>
                    <h3 className="font-display text-xl font-bold text-[#111315] mt-1.5 group-hover:text-[#FF6900] transition-colors">
                      IDIADA & Automotive
                    </h3>
                    <p className="text-sm text-[#4A5360] mt-2 leading-relaxed">
                      ADAS proving-ground testing, global vehicle homologation, EV safety, and
                      statutory vehicle inspection station networks.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111315] mt-5">
                    View IDIADA roles
                    <ArrowRight className="w-3.5 h-3.5 text-[#FF6900]" />
                  </span>
                </div>
              </button>

              {/* 04. Corporate & Digital / Graduate Pathways (Clean Typographic Card) */}
              <div className="lg:col-span-7 bg-[#111315] text-white rounded-xl p-8 sm:p-10 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-mono text-[#FF6900] tabular-nums">
                    04 · Global Digital & Graduate Programs
                  </p>
                  <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-2 [text-wrap:balance]">
                    Digital inspection software and early-career engineering tracks
                  </h3>
                  <p className="text-sm text-white/75 mt-3 leading-relaxed max-w-xl">
                    Beyond field inspection and laboratory accreditation, our Corporate & Digital
                    teams build the internal platforms, certificate workflows, and telemetry tools
                    powering Applus+ operations across Europe, the Americas, Middle East, and
                    Asia-Pacific.
                  </p>
                </div>

                <div className="mt-8 pt-6 border-t border-white/15 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-6">
                    <button
                      type="button"
                      onClick={() => handleSelectDivisionFromBento('Corporate & Digital')}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-white hover:text-[#FF6900] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Corporate & Digital ({divisionCounts['Corporate & Digital'] ?? 0})
                      <ArrowRight className="w-4 h-4 text-[#FF6900]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectDivisionFromBento('Automotive')}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/80 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Automotive ({divisionCounts['Automotive'] ?? 0})
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                  <a
                    href={APPLUS_MAIN_SITE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-white/65 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    Visit applus.com
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Open Roles Board */}
        <section id="roles" className="py-20 bg-white border-t border-[#E2E6EC]">
          <div className="max-w-[1280px] mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-xs font-semibold text-[#FF6900]">Current Openings</p>
                <h2 className="font-display text-3xl font-bold tracking-tight text-[#111315] mt-2">
                  Open requisitions
                </h2>
              </div>
              <p className="text-sm text-[#4A5360] tabular-nums">
                Showing <strong className="text-[#111315]">{jobs.length}</strong> open{' '}
                {jobs.length === 1 ? 'position' : 'positions'}
              </p>
            </div>

            {/* Search & Filter Toolbar */}
            <div className="space-y-4 pb-6 border-b border-[#E2E6EC]">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-7 relative">
                  <Search
                    className="w-4 h-4 text-[#6B7482] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by job title, city, certification, or requisition ID..."
                    aria-label="Search open positions"
                    className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div className="md:col-span-3 flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#5B6472] shrink-0" aria-hidden="true" />
                  <select
                    aria-label="Filter by work mode"
                    value={selectedWorkMode}
                    onChange={(e) => setSelectedWorkMode(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="All">All Work Modes</option>
                    <option value="On-site">On-site</option>
                    <option value="Hybrid">Hybrid</option>
                    <option value="Remote">Remote</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedDivision('All');
                      setSelectedWorkMode('All');
                    }}
                    className="w-full px-4 py-2.5 text-sm font-medium text-[#3A424D] bg-[#F7F8FA] hover:bg-[#ECEFF4] border border-[#D4DAE3] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Reset Filters
                  </button>
                </div>
              </div>

              {/* Division Segmented Filter Controls */}
              <div
                role="tablist"
                aria-label="Filter roles by division"
                className="flex items-center gap-1.5 flex-wrap pt-1"
              >
                {(['All', ...DIVISIONS] as const).map((div) => {
                  const active = selectedDivision === div;
                  return (
                    <button
                      key={div}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedDivision(div)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#111315] text-white'
                          : 'bg-[#F1F3F6] text-[#4A5360] hover:bg-[#E4E8EE] hover:text-[#111315]'
                      }`}
                    >
                      {div}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Requisition Rows */}
            <div className="divide-y divide-[#E2E6EC]">
              {loading ? (
                <div className="py-8 space-y-4">
                  {[1, 2, 3, 4].map((skeleton) => (
                    <div
                      key={skeleton}
                      className="h-20 bg-[#F1F3F6] rounded-lg animate-pulse"
                    />
                  ))}
                </div>
              ) : error ? (
                <div className="py-12 text-center">
                  <p className="text-sm text-[#B91C1C]">{error}</p>
                  <button
                    type="button"
                    onClick={() => void loadJobs()}
                    className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#111315] rounded-lg cursor-pointer"
                  >
                    Retry Loading
                  </button>
                </div>
              ) : jobs.length === 0 ? (
                <div className="py-16 text-center">
                  <p className="font-display text-lg font-bold text-[#111315]">
                    No open requisitions match your current filters
                  </p>
                  <p className="text-sm text-[#5B6472] mt-1.5">
                    Try clearing your search term or selecting all Applus+ divisions.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedDivision('All');
                      setSelectedWorkMode('All');
                    }}
                    className="mt-5 px-4 py-2 text-xs font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] rounded-lg cursor-pointer"
                  >
                    Show All Open Roles
                  </button>
                </div>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    className="py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#FAFBFD] -mx-4 px-4 rounded-lg transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6472] tabular-nums">
                        <span className="font-mono font-medium text-[#111315]">
                          {job.requisitionCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#FF6900]">{job.division}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.department}</span>
                        <span aria-hidden="true">·</span>
                        <span>Posted {formatShortDate(job.createdAt)}</span>
                      </div>

                      <h3 className="font-display text-lg sm:text-xl font-bold text-[#111315] mt-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedJob(job)}
                          className="text-left hover:text-[#FF6900] transition-colors cursor-pointer"
                        >
                          {job.title}
                        </button>
                      </h3>

                      <p className="text-sm text-[#4A5360] mt-1.5 line-clamp-2 max-w-3xl">
                        {job.summary}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6472] mt-2.5">
                        <span>{job.location}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.workMode}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.employmentType}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{job.salaryRange}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 pt-2 lg:pt-0">
                      <button
                        type="button"
                        onClick={() => setSelectedJob(job)}
                        className="px-4 py-2.5 text-sm font-semibold text-[#111315] bg-white border border-[#D4DAE3] hover:border-[#111315] hover:bg-[#111315] hover:text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        View & Apply
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Candidate Status Tracker */}
        <ApplicationTracker
          prefillCode={trackedRef?.code}
          prefillEmail={trackedRef?.email}
        />
      </main>

      {/* Quiet Corporate Footer */}
      <footer className="bg-[#111315] text-white/80 border-t border-white/10">
        <div className="max-w-[1280px] mx-auto px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-display text-base font-extrabold text-white tracking-tight">
              Applus<span className="text-[#FF6900]">+</span> Recruitment System
            </p>
            <p className="text-xs text-white/60 mt-1">
              Together beyond standards · Local recruitment portal connected to Applus+ global
              careers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs">
            <a href="#roles" className="hover:text-white transition-colors">
              Open Roles
            </a>
            <a href="#divisions" className="hover:text-white transition-colors">
              Divisions
            </a>
            <a href="#track" className="hover:text-white transition-colors">
              Track Application
            </a>
            <a
              href={APPLUS_MAIN_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              applus.com/global/en
            </a>
            <button
              type="button"
              onClick={onOpenHrPortal}
              className="text-[#FF6900] hover:underline underline-offset-4 font-semibold cursor-pointer"
            >
              HR Administration
            </button>
          </div>
        </div>
      </footer>

      {selectedJob && (
        <RoleDetailModal
          job={selectedJob}
          onClose={() => setSelectedJob(null)}
          onSubmitted={handleApplicationSubmitted}
        />
      )}
    </div>
  );
}
