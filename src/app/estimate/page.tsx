"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Search,
  MapPin,
  BedDouble,
  Users,
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  Shield,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Building2,
  GraduationCap,
  Plane,
  TrainFront,
  Bus,
  TrainTrack,
  Calendar,
  Ticket,
  Heart,
  Star,
  Phone,
  FileText,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  Loader2,
  DollarSign,
  BarChart3,
  Target,
  Zap,
  Clock,
  Home,
  HelpCircle,
  PoundSterling,
  Wrench,
  MessageSquare,
  Camera,
  ClipboardCheck,
  LineChart,
  BookOpen,
  RefreshCw,
  ShieldCheck,
  Eye,
  Briefcase,
  Baby,
  PartyPopper,
  Info,
  Wifi,
  Flame,
  Palmtree,
  Droplets,
  Sparkles,
  Car,
  Monitor,
  Coffee,
  Database,
  Calculator,
  Globe,
  ExternalLink,
  HardHat,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Presentation from "@/components/Presentation";
import { AddressAutocomplete, splitAddressAndPostcode } from "@/components/AddressAutocomplete";
import { AccuracyPanel } from "@/components/AccuracyPanel";
import { SetupCalculator } from "@/components/SetupCalculator";
import { AnalyserNarrator } from "@/components/AnalyserNarrator";
import { ListingLinkBox } from "./_components/ListingLinkBox";
import { ReportOptions } from "@/components/credit/ReportOptions";
import { dealReturnPath, returnLabel } from "@/lib/listing/return-path";
import { averageReviewCount, averageRating } from "@/lib/listing/competitors";
import { DealChargeSheet } from "@/app/deals/_components/DealChargeSheet";
import { cardForConfirmAction } from "@/app/deals/actions";
import type { ConfirmView } from "@/lib/deal-charges/pay-core";
import type { SheetAnswer } from "@/lib/deal-charges/sheet-view";
import { creditFetch, preflight, notifyCreditChanged, formatGbp as formatCredit } from "@/lib/credit/client";
import { type FunnelMode, type FunnelPrefill, funnelAnalyseUrl, funnelLabel, reportPdfUrl } from "@/lib/funnels/mode";
import { stripStayfulPitch } from "@/lib/funnels/whitelabel";
import { consentText } from "@/lib/funnels/brand";
import { TurnstileWidget, resetTurnstile } from "@/components/TurnstileWidget";
import { useCreditOptional } from "@/components/credit/CreditProvider";
import { SourceListingCard } from "./_components/SourceListingCard";
import { DealPanel } from "./_components/DealPanel";
import { atCurrentMortgageResult } from "@/lib/analysis/deal-figures";
import { CashflowChart } from "./_components/CashflowChart";
import { CompetitorsPanel } from "./_components/CompetitorsPanel";
import { DueDiligencePanel } from "./_components/DueDiligencePanel";
import { ProjectReportPanel } from "./_components/ProjectReportPanel";
import { parseReportProject, type ReportProjectMine } from "@/lib/project/report";
import { SecondOpinionCard } from "./_components/SecondOpinionCard";
import { PmiAddonCard } from "@/components/report/PmiAddonCard";
import type { PriceLabel } from "@/lib/credit/deal-pricing";
import { EarningsRangeStrip } from "./_components/EarningsRangeStrip";
import { beatTargets, earningsRangeOf, MIN_TOP_BADGE_LISTINGS, topQuarterThreshold } from "@/lib/comps/earnings";
import { readLocalTrend } from "@/lib/comps/local-trend";
import { comparablesSourceLine, readListingsNearby } from "@/lib/comps/nearby";
import { readMonthlyOccupancy, readStayProfile, staySentence, turnoversByMonth } from "@/lib/comps/stays";
import { readResolvedListing, RESOLVE_NETWORK_ERROR, type ResolvedListing } from "./_components/listing-client-types";
import type { AnalysisResult, RiskLevel, VerdictFit } from "@/lib/types";
import { BuyToLetInstead } from "@/components/report/BuyToLetInstead";
import { DEMO_MAP } from "@/lib/demo-data";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
  AreaChart,
  Area,
  ComposedChart,
  Line,
} from "recharts";

// ─── Helpers ──────────────────────────────────────────────────────

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// Seasonal weighting for monthly occupancy distribution
const SEASONAL_WEIGHTS = [0.7, 0.72, 0.85, 0.95, 1.05, 1.15, 1.25, 1.3, 1.1, 0.9, 0.75, 0.65];

function gbp(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function fitColor(fit: VerdictFit): string {
  if (fit === "strong") return "bg-success text-success-foreground";
  if (fit === "moderate") return "bg-warning text-warning-foreground";
  return "bg-destructive text-destructive-foreground";
}

function fitBorder(fit: VerdictFit): string {
  if (fit === "strong") return "border-l-success";
  if (fit === "moderate") return "border-l-warning";
  return "border-l-destructive";
}

function riskColor(level: RiskLevel): string {
  if (level === "low") return "bg-success text-success-foreground";
  if (level === "moderate") return "bg-warning text-warning-foreground";
  return "bg-destructive text-destructive-foreground";
}

function riskTextColor(level: RiskLevel): string {
  if (level === "low") return "text-success";
  if (level === "moderate") return "text-warning";
  return "text-destructive";
}

function roundReviewRating(rating: number): string {
  return (Math.round(rating * 100) / 100).toFixed(2);
}

function formatRelativeTime(iso: string): string {
  const now = Date.now();
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "just now";
  const diffSec = Math.max(0, Math.round((now - then) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay}d ago`;
}

function Badge({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${className}`}
    >
      {children}
    </span>
  );
}

function SectionHeading({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: React.ElementType;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-6 text-center">
      <div className="flex items-center justify-center gap-2">
        <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
        <h2 className="text-xl font-bold text-foreground">{title}</h2>
      </div>
      {subtitle && (
        <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
      )}
    </div>
  );
}

// Circular score SVG component
function CircularScore({
  score,
  max,
  size = 160,
  strokeWidth = 12,
  color = "#64a064",
  label,
}: {
  score: number;
  max: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = (score / max) * circumference;
  const center = size / 2;

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size} className="transform -rotate-90">
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="currentColor"
          className="text-muted/50"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={circumference - progress}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute flex flex-col items-center justify-center" style={{ width: size, height: size }}>
        <span className="text-4xl font-bold text-foreground">{score}</span>
        <span className="text-sm text-muted-foreground">/{max}</span>
      </div>
      {label && (
        <p className="mt-2 text-sm font-semibold text-foreground">{label}</p>
      )}
    </div>
  );
}

// ─── Tab definitions ─────────────────────────────────────────────

const TAB_SECTIONS = [
  { id: "overview", label: "Overview", icon: Home, num: 1 },
  { id: "project", label: "Project", icon: Wrench, num: 0 },
  { id: "deal", label: "Deal", icon: Calculator, num: 0 },
  { id: "comparables", label: "Comparables", icon: Building2, num: 2 },
  { id: "amenities", label: "Amenities", icon: Sparkles, num: 3 },
  { id: "revenue", label: "Revenue", icon: PoundSterling, num: 4 },
  { id: "forecast", label: "Forecast", icon: LineChart, num: 5 },
  { id: "local-area", label: "Local Area", icon: MapPin, num: 6 },
  { id: "due-diligence", label: "Due diligence", icon: ShieldCheck, num: 0 },
  { id: "bookings", label: "Bookings", icon: Target, num: 7 },
  { id: "risk", label: "Risk", icon: AlertTriangle, num: 8 },
  { id: "faq", label: "FAQ", icon: HelpCircle, num: 10 },
] as const;

/** The UK calendar date of an instant, as YYYY-MM-DD. */
function ukDay(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(typeof iso === "string" ? new Date(iso) : iso);
}

/** A saved Full analysis says when its figures were found once that is not today (UK). */
function analysedBeforeToday(iso: string): boolean {
  const t = Date.parse(iso);
  return Number.isFinite(t) && ukDay(new Date(t)) < ukDay(new Date());
}

function ukLongDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
}

// ─── Main Component ─────────────────────────────────────────────

// Optional `initialResult` lets a host route (e.g. the public /demo-report
// preview) seed the analyser with a ready-made report so it renders the
// result immediately, instead of the empty property-input form.
// `initialExpensesExpanded` opens the "Customise expenses" panel on load so
// the self-managed management-fee toggle is visible without hunting for it.
// The real /estimate route renders this with no props (Next passes route
// props, which are ignored), so behaviour there is unchanged.
// `funnel` turns this into a public white-label page: the same analyser and
// the same report, submitted to the funnel's own route and charged to the
// funnel's OWNER rather than to the person filling it in. Every branch below
// is guarded `funnel ? … : …` with the members-only path as the default, so
// /estimate behaves exactly as it did.
// `prefill` carries details the customer already had, passed into their funnel
// link as ?name=&email=&phone= so the prospect does not key in what they have
// already given. Parsed and filtered server-side (see parseFunnelPrefill) —
// consent is deliberately not among them and never can be.
type HomePageProps = {
  initialResult?: AnalysisResult;
  initialExpensesExpanded?: boolean;
  funnel?: FunnelMode;
  prefill?: FunnelPrefill;
  /** Batch 69: the landing link ad code, utm fields and fbclid, strings only, sent with the funnel submission. */
  sources?: Record<string, string>;
  /**
   * A saved Full analysis of a feed deal (Batch 10, /reports/[id]): when its
   * figures were found, shown as "Analysed on" if that was before today, and
   * the PMI second opinion on offer when it has none (this member's price).
   * On a Project deal's report (Batch 17), the reader's own locked figures,
   * read with the page and never stored on the report.
   */
  savedAnalysis?: { dealId: string; analysedAt: string | null; pmi: PriceLabel | null; pmiNote?: string | null; pmiTopUp?: boolean; projectMine?: ReportProjectMine | null };
};

/**
 * The wordmark at the top of every surface. On a funnel it is the customer's
 * logo, or their name as text when they have not set one — never ours.
 *
 * A customer's logo is rendered with a plain <img> rather than next/image on
 * purpose: next/image refuses any host missing from `images.remotePatterns`,
 * and the alternative — allowing every host — turns the image optimiser into
 * an open proxy for arbitrary URLs. Logos are small, so there is nothing to
 * optimise away.
 */
function BrandMark({
  funnel,
  width,
  height,
  className,
  priority,
}: {
  funnel?: FunnelMode;
  width: number;
  height: number;
  className?: string;
  priority?: boolean;
}) {
  if (!funnel) {
    return <Image alt="Stayful" width={width} height={height} className={className} src="/images/stayful-logo.png" priority={priority} />;
  }
  const label = funnelLabel(funnel);
  if (funnel.brand.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- see the note above: an arbitrary customer host cannot go through next/image.
      <img alt={label} src={funnel.brand.logoUrl} width={width} height={height} className={className} loading={priority ? "eager" : "lazy"} />
    );
  }
  return <span className={`font-semibold tracking-tight ${className ?? ""}`}>{label}</span>;
}

export default function HomePage({ initialResult, initialExpensesExpanded, funnel, prefill, sources, savedAnalysis }: HomePageProps = {}) {
  const [address, setAddress] = useState("");
  const [postcode, setPostcode] = useState("");
  const [email, setEmail] = useState(prefill?.email ?? "");
  const [bedrooms, setBedrooms] = useState("2");
  const [guests, setGuests] = useState("6"); // Auto-calculated: (bedrooms × 2) + 2
  const [bathrooms, setBathrooms] = useState("1");
  const [propertyType, setPropertyType] = useState("Flat");
  const [parking, setParking] = useState("no_parking");
  const [outdoorSpace, setOutdoorSpace] = useState("none");
  // Listing link (Rightmove / OnTheMarket / Airbnb) that prefilled this form
  const [listing, setListing] = useState<ResolvedListing | null>(null);
  const [purchasePrice, setPurchasePrice] = useState("");
  const [advertisedRent, setAdvertisedRent] = useState("");
  // Funnel-only: a lead needs a name to be worth anything, a phone number is
  // optional (it is the field most likely to lose a form fill), and consent
  // is required because the customer is the data controller.
  const [leadName, setLeadName] = useState(prefill?.name ?? "");
  const [leadPhone, setLeadPhone] = useState(prefill?.phone ?? "");
  // Never prefilled. The prospect ticks this themselves or no lead is captured.
  const [consent, setConsent] = useState(false);
  // Turnstile's solved token. Null until the challenge passes, and null
  // again once it expires — the widget clears it both ways.
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const listingGuestsRef = useRef<{ bedrooms: string; guests: string } | null>(null);
  const autoListingRef = useRef(false);
  // ?back= from a deal or My deals: where "Back to this deal" goes. A report
  // run with it is the deal's, and the deal is never charged for a second.
  const [backHref, setBackHref] = useState<string | null>(null);
  // One run at a time (see handleSubmit).
  const submittingRef = useRef(false);
  // The listing ?listing= brought in: only its report is the deal's.
  const urlListingRef = useRef<string | null>(null);
  // Whether this render is a public white-label funnel. A ref because the
  // unload handlers below read it without wanting to re-register.

  // Address input mode: "auto" uses Google Places autocomplete (default),
  // "manual" falls back to the original two freeform fields. selectedAutoAddress
  // tracks the last picked suggestion so we can render a compact confirmation
  // row with a Change button instead of the search input.
  const [entryMode, setEntryMode] = useState<"auto" | "manual">("auto");
  const [selectedAutoAddress, setSelectedAutoAddress] = useState<{ address: string; postcode: string } | null>(null);

  // User-adjustable expense formula. null means "use default".
  //   Platform default: 15 %
  //   Management default: 15 %
  //   Cleaning default: 18 % of gross, per month → seeded from the Expected revenue gross
  // These inputs feed BOTH hero net-revenue columns and downstream sections
  // (Revenue Breakdown, Profit Calculator). Reset on every fresh analysis.
  const [expensesExpanded, setExpensesExpanded] = useState(initialExpensesExpanded ?? false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [platformFeePct, setPlatformFeePct] = useState<number | null>(null);
  const [mgmtFeePct, setMgmtFeePct] = useState<number | null>(null);
  // When true the property is self-managed: the management fee is removed
  // entirely and every net/profit figure recomputes without it.
  const [selfManaged, setSelfManaged] = useState(false);
  const [cleaningMonthly, setCleaningMonthly] = useState<number | null>(null);
  const [overheadMortgage, setOverheadMortgage] = useState<number | null>(null);
  const [overheadBills, setOverheadBills] = useState<number | null>(null);
  const [overheadOther, setOverheadOther] = useState<number | null>(null);
  const setupSnapshotRef = useRef<import("@/components/SetupCalculator").SetupCalculatorSnapshot | null>(null);

  const [loading, setLoading] = useState(false);
  // Academy Batch 17: the card confirm sheet, opened when /api/analyse answers 402 payment_required.
  const [chargeSheet, setChargeSheet] = useState<ConfirmView | null>(null);
  const analyseBodyRef = useRef<string | null>(null);
  const reusedRef = useRef(false);

  const creditCtx = useCreditOptional();
  // Standard report by default; the PMI second opinion is a paid add-on chosen per report.
  const [enhanced, setEnhanced] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A Turnstile token is single-use. If a submission is rejected for ANY
  // other reason — a postcode we cannot place, a funnel out of credit, a
  // dropped stream — the token is already spent, and the retry would fail
  // the security check instead of showing the prospect the real problem.
  //
  // Resetting on `error` rather than at each call site covers every path
  // there is now and every one added later, which matters because the ways a
  // submission can fail outnumber the ways it can succeed.
  useEffect(() => {
    if (!error || !funnel) return;
    setTurnstileToken(null);
    resetTurnstile();
  }, [error, funnel]);
  const [result, setResult] = useState<AnalysisResult | null>(initialResult ?? null);
  const [showPresentation, setShowPresentation] = useState(false);
  const [progress, setProgress] = useState(0);
  const [completedStages, setCompletedStages] = useState<Set<string>>(new Set());
  const [currentMessage, setCurrentMessage] = useState("");

  // Tab / scroll tracking state
  const [activeTab, setActiveTab] = useState("overview");
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  // Sidebar state
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // User-curated comp exclusions — keyed by comp index in r.shortLet.comparables.
  // Excluded comps are dimmed in the grid and removed from all aggregate stats
  // (avg ADR/Occ/Revenue, Top badges, Decision Engine, Filtered Estimate). The
  // V4 "Expected revenue" headline is unaffected — it is built from the full
  // comparable pool.
  const [excludedComps, setExcludedComps] = useState<Set<number>>(new Set());

  // FAQ accordion state — only one item open at a time; null = all collapsed.
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  // Reset exclusions + expense overrides whenever a fresh analysis result
  // arrives so users don't accidentally carry filters or cost inputs from
  // a previous property into a new one. Skip the very first run when the page
  // was seeded via props (demo preview) so the seeded panel/toggle state is
  // preserved; subsequent real analyses still reset normally.
  const skipResultResetRef = useRef(Boolean(initialResult));
  useEffect(() => {
    if (skipResultResetRef.current) {
      skipResultResetRef.current = false;
      return;
    }
    setExcludedComps(new Set());
    setPlatformFeePct(null);
    setMgmtFeePct(null);
    setSelfManaged(false);
    setCleaningMonthly(null);
    setExpensesExpanded(false);
  }, [result]);

  const setSectionRef = useCallback((id: string) => (el: HTMLElement | null) => {
    sectionRefs.current[id] = el;
  }, []);

  // IntersectionObserver for active tab tracking
  useEffect(() => {
    if (!result) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestEntry: IntersectionObserverEntry | null = null;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (!bestEntry || entry.intersectionRatio > bestEntry.intersectionRatio) {
              bestEntry = entry;
            }
          }
        }
        if (bestEntry && bestEntry.target.id) {
          setActiveTab(bestEntry.target.id);
        }
      },
      { rootMargin: "-80px 0px -60% 0px", threshold: [0, 0.25, 0.5] }
    );

    const timer = setTimeout(() => {
      TAB_SECTIONS.forEach(({ id }) => {
        const el = sectionRefs.current[id];
        if (el) observer.observe(el);
      });
    }, 100);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [result]);

  // Auto-recalculate guests when bedrooms changes: (beds * 2) + 2
  useEffect(() => {
    // A listing that states its own guest capacity wins over the formula, but
    // only for the bedroom count it came with; any later edit uses the formula.
    const fromListing = listingGuestsRef.current;
    listingGuestsRef.current = null;
    if (fromListing && fromListing.bedrooms === bedrooms) {
      setGuests(fromListing.guests);
      return;
    }
    const numBeds = Number(bedrooms);
    if (!isNaN(numBeds) && numBeds > 0) {
      setGuests(String(numBeds * 2 + 2));
    }
  }, [bedrooms]);

  // Prefill every field from a resolved listing link.
  const applyListing = useCallback((res: ResolvedListing) => {
    const p = res.prefill;
    setListing(res);
    listingGuestsRef.current = { bedrooms: String(p.bedrooms), guests: String(p.guests) };
    setAddress(p.address);
    setPostcode(p.postcode);
    setSelectedAutoAddress({ address: p.address, postcode: p.postcode });
    setEntryMode("auto");
    setBedrooms(String(p.bedrooms));
    setGuests(String(p.guests));
    setBathrooms(String(p.bathrooms));
    setPropertyType(p.propertyType);
    setParking(p.parking);
    setOutdoorSpace(p.outdoorSpace);
    setPurchasePrice(p.purchasePrice ? String(p.purchasePrice) : "");
    setAdvertisedRent(p.advertisedRent ? String(p.advertisedRent) : "");
    setError(null);
  }, []);

  // /estimate?listing=<url> (from the Market Explorer or a shared link):
  // resolve the link on first load and prefill the form.
  useEffect(() => {
    if (initialResult || autoListingRef.current) return;
    const url = new URLSearchParams(window.location.search).get("listing");
    if (!url) return;
    autoListingRef.current = true;
    (async () => {
      try {
        const res = await creditFetch("/api/listing/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        });
        const result = await readResolvedListing(res);
        if (result.ok) {
          urlListingRef.current = result.listing.snapshot.canonicalUrl;
          applyListing(result.listing);
        }
        else setError(result.error);
      } catch {
        setError(RESOLVE_NETWORK_ERROR);
      }
    })();
  }, [initialResult, applyListing]);

  useEffect(() => {
    if (funnel) return;
    setBackHref(dealReturnPath(new URLSearchParams(window.location.search).get("back")));
  }, [funnel]);

  // Auto-collapse sidebar on mobile
  useEffect(() => {
    const checkWidth = () => {
      if (window.innerWidth < 768) {
        setSidebarCollapsed(true);
      }
    };
    checkWidth();
    window.addEventListener("resize", checkWidth);
    return () => window.removeEventListener("resize", checkWidth);
  }, []);

  // Load demo data when ?demo=<key> is in the URL
  // Supports: ?demo=true (Newcastle), ?demo=manchester, ?demo=newcastle
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const demoKey = params.get("demo");
    if (demoKey && DEMO_MAP[demoKey]) {
      const demoData = DEMO_MAP[demoKey];
      setResult(demoData);
      setAddress(demoData.property.address);
      setPostcode(demoData.property.postcode);
      setBedrooms(String(demoData.property.bedrooms));
      setGuests(String(demoData.property.guests));
    }
  }, []);

  const scrollToSection = (id: string) => {
    const el = sectionRefs.current[id];
    if (el) {
      const yOffset = -20;
      const y = el.getBoundingClientRect().top + window.scrollY + yOffset;
      window.scrollTo({ top: y, behavior: "smooth" });
    }
  };

  const ANALYSIS_STAGES = [
    { key: "geocoding", label: "Locating property..." },
    { key: "short_let", label: "Fetching short-let data..." },
    { key: "long_let", label: "Fetching long-let valuation..." },
    { key: "amenities", label: "Finding nearby amenities..." },
    { key: "events", label: "Discovering local events..." },
    { key: "analysis", label: "Running analysis..." },
  ];

  // The Run button is only disabled once `preflight` has answered, so a second
  // click during that round trip used to start (and charge) a second report.
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await runSubmit();
    } finally {
      submittingRef.current = false;
    }
  };

  // Academy Batch 17: the sheet's Continue pays for this analysis (POST /api/analyse/pay, same body), then runSubmit runs it.
  const payForAnalysisSheet = async (): Promise<SheetAnswer> => {
    const body = analyseBodyRef.current;
    if (!body) return { status: "pending" };
    try {
      const res = await fetch("/api/analyse/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body });
      if (res.status === 401) return { status: "signed_out" };
      const data = (await res.json()) as { status?: unknown; reused?: boolean; reportId?: string };
      if (typeof data.status !== "string") return { status: "pending" };
      if (data.status === "unlocked" && data.reused && typeof data.reportId === "string") {
        reusedRef.current = true;
        window.location.assign(`/reports/${encodeURIComponent(data.reportId)}`);
      }
      return data as SheetAnswer;
    } catch {
      return { status: "pending" };
    }
  };

  const runSubmit = async () => {
    setError(null);
    // A report for the deal this page was opened from (?listing= with ?back=),
    // not another listing analysed afterwards on the same page.
    const fromDeal = Boolean(backHref) && listing !== null && listing.snapshot.canonicalUrl === urlListingRef.current;
    // Credit check before anything is spent; opens the top-up modal when
    // short. A funnel prospect has no account and no credit of their own —
    // solvency is the funnel owner's, checked server-side by its route.
    // A preview is for looking at branding, not for spending money.
    if (funnel?.preview) {
      setError("This is a preview. Submissions are disabled here — share your funnel link to take real enquiries.");
      return;
    }
    // Card charges on: the credit check does not apply, the confirm sheet does.
    let cardCharges = false;
    if (!funnel) {
      try {
        const v = await cardForConfirmAction();
        cardCharges = "price" in v && v.enabled;
      } catch {
        cardCharges = false;
      }
    }
    if (!funnel && !cardCharges && !(await preflight(enhanced ? "report_enhanced" : "report"))) return;
    setLoading(true);
    setProgress(0);
    setCompletedStages(new Set());
    setCurrentMessage("Starting analysis...");

    try {
      // creditFetch exists to intercept a 402 into the member's top-up modal.
      // On a funnel there is no member and no modal, so plain fetch.
      const doFetch = funnel ? fetch : creditFetch;
      const requestBody = JSON.stringify({
          address,
          postcode,
          email,
          bedrooms: Number(bedrooms),
          guests: Number(guests),
          bathrooms: Number(bathrooms),
          parking,
          outdoorSpace,
          propertyType,
          enhanced: funnel ? funnel.reportDepth === "enhanced" : enhanced,
          ...(funnel ? { name: leadName, phone: leadPhone, consent, turnstileToken, ...(sources && Object.keys(sources).length > 0 ? { sources } : {}) } : {}),
          ...(purchasePrice !== "" && Number(purchasePrice) > 0 && { purchasePrice: Number(purchasePrice) }),
          ...(advertisedRent !== "" && Number(advertisedRent) > 0 && { advertisedRent: Number(advertisedRent) }),
          ...(listing && {
            sourceListing: {
              url: listing.snapshot.canonicalUrl,
              kind: listing.snapshot.kind,
              title: listing.snapshot.title,
              photo: listing.snapshot.photos[0],
            },
            checkedListingId: listing.checkedListingId ?? undefined,
            fromDeal,
          }),
        });
      if (!funnel) analyseBodyRef.current = requestBody;
      const res = await doFetch(funnel ? funnelAnalyseUrl(funnel.token) : "/api/analyse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestBody,
      });

      if (!res.ok) {
        const data = await res.json();
        // Card charges: pay on the confirm sheet, then run it again.
        if (res.status === 402 && data.code === "payment_required" && !funnel) {
          try {
            const v = await cardForConfirmAction();
            if ("price" in v && v.enabled) {
              setChargeSheet(v);
              setLoading(false);
              return;
            }
          } catch {
            /* fall through to the error line */
          }
        }
        // The deal already has its report (or a tab ran it first): open it, never run it again.
        if (res.status === 409 && typeof data.reportId === "string") {
          window.location.assign(`/reports/${encodeURIComponent(data.reportId)}${fromDeal && backHref ? `?back=${encodeURIComponent(backHref)}` : ""}`);
          return;
        }
        setError(data.error || "Something went wrong. Please try again.");
        setLoading(false);
        return;
      }

      if (!res.body) {
        setError("Streaming not supported by this browser.");
        setLoading(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const event = JSON.parse(line.slice(6));

              if (event.stage === "error") {
                setError(event.message);
                setLoading(false);
                return;
              }

              if (event.progress != null) {
                setProgress(event.progress);
              }
              if (event.message) {
                setCurrentMessage(event.message);
              }

              if (event.stage === "geocoding" && event.progress >= 20) {
                setCompletedStages((prev) => new Set(prev).add("geocoding"));
              }
              if (event.stage === "short_let") {
                setCompletedStages((prev) => new Set(prev).add("short_let"));
              }
              if (event.stage === "long_let") {
                setCompletedStages((prev) => new Set(prev).add("long_let"));
              }
              if (event.stage === "amenities" && event.progress >= 75) {
                setCompletedStages((prev) => new Set(prev).add("amenities"));
              }
              if (event.stage === "events") {
                setCompletedStages((prev) => new Set(prev).add("events"));
              }
              if (event.stage === "analysis") {
                setCompletedStages((prev) => new Set(prev).add("analysis"));
              }

              if (event.stage === "complete" && event.data) {
                setResult(event.data as AnalysisResult);
                // From a deal: the address becomes the saved report, so a refresh
                // reopens it rather than offering the form (and a charge) again.
                if (fromDeal && backHref && typeof event.data.reportId === "string") window.history.replaceState(null, "", `/reports/${encodeURIComponent(event.data.reportId)}?back=${encodeURIComponent(backHref)}`);
                if (!funnel) {
                  if (event.credit && typeof event.credit.chargedPence === "number" && event.credit.chargedPence > 0) creditCtx?.toast(`This report used ${formatCredit(event.credit.chargedPence)} of credit`);
                  notifyCreditChanged();
                }
                setLoading(false);
                return;
              }
            } catch {
              // Skip malformed JSON lines
            }
          }
        }
      }

      if (!result) {
        setError("Analysis stream ended unexpectedly. Please try again.");
        setLoading(false);
      }
    } catch {
      setError(
        "Could not reach the server. Please check your connection and try again."
      );
      setLoading(false);
    }
  };

  const handleReset = () => {
    setResult(null);
    setError(null);
    setAddress("");
    setPostcode("");
    setEntryMode("auto");
    setSelectedAutoAddress(null);
    setListing(null);
    setPurchasePrice("");
    setAdvertisedRent("");
  };

  // ─── Loading State ──────────────────────────────────────────────

  if (loading) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4">
        <div className="flex w-full max-w-md flex-col items-center gap-6 text-center">
          <BrandMark
            funnel={funnel} width={140} height={45} className="h-10 w-auto" priority
          />
          <div className="flex items-center gap-3">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <span className="text-lg font-medium text-foreground">
              Analysing your property...
            </span>
          </div>

          {/* Progress bar */}
          <div className="w-full">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>{currentMessage}</span>
              <span className="font-mono font-semibold">{progress}%</span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-500 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* Stage checklist */}
          <div className="w-full space-y-2 text-left">
            {ANALYSIS_STAGES.map((stage) => {
              const done = completedStages.has(stage.key);
              return (
                <div
                  key={stage.key}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ring-1 transition-colors duration-300 ${
                    done
                      ? "bg-success/10 text-success ring-success/20"
                      : "bg-card text-card-foreground ring-foreground/10"
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-success" />
                  ) : (
                    <div className="h-4 w-4 flex-shrink-0 animate-pulse rounded-full border-2 border-muted-foreground/30" />
                  )}
                  <span className={done ? "line-through opacity-70" : ""}>
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>

          <p className="max-w-md text-xs text-muted-foreground">
            Gathering data from Airbtics, PropertyData, Google Places, and
            Ticketmaster. This usually takes 10-20 seconds.
          </p>
        </div>
      </main>
    );
  }

  // ─── Report State ───────────────────────────────────────────────

  if (result) {
    // A report saved before Batch 16b reads at the current (interest-only) mortgage, its months rebuilt; a current one is untouched.
    const r = atCurrentMortgageResult(result);
    const f = r.financials;
    const v = r.verdict;
    const risk = r.risk;

    // From the comparables' own histories (absent on older reports).
    const earningsRange = earningsRangeOf(r.shortLet);
    const localTrend = readLocalTrend(r.shortLet.localTrend);
    const listingsNearby = readListingsNearby(r.shortLet.listingsNearby);
    const storedMonthlyOcc = readMonthlyOccupancy(r.shortLet.monthlyOccupancy);
    const stayProfile = readStayProfile(r.shortLet.stayProfile);
    const stayLine = stayProfile
      ? staySentence(stayProfile, turnoversByMonth({ monthlyOccupancy: storedMonthlyOcc, occupancyRate: r.shortLet.occupancyRate, profile: stayProfile }))
      : null;

    // Monthly chart data. `band` is the middle half of similar listings that
    // month (P25–P75), when the report carries the monthly range.
    const band = earningsRange.monthly;
    const chartData = MONTHS.map((month, i) => ({
      month,
      "Short Let": r.shortLet.monthlyRevenue[i],
      "Long Let": Math.round(r.longLet.monthlyRent),
      band: band && band.p25[i] !== null && band.p75[i] !== null ? [band.p25[i] as number, band.p75[i] as number] : null,
    }));

    // Revenue cost breakdown — user-adjustable via the "Customise expenses"
    // panel in the hero. Each override is null until the user edits that row,
    // at which point the typed value sticks. Defaults:
    //   platform 15 % · management 15 % · cleaning 18 % of gross (per month)
    // The cleaning default is seeded off the V4 PMI Expected revenue gross so it
    // doesn't jump when the user excludes comps (Filtered gross moves).
    const grossAnnual = f.shortLetGrossAnnual;
    const DEFAULT_PLATFORM_PCT = 15;
    const DEFAULT_MGMT_PCT = 15;
    const DEFAULT_CLEANING_PCT_OF_GROSS = 0.18;
    const effPlatformPct = platformFeePct ?? DEFAULT_PLATFORM_PCT;
    // Self-managing removes the management fee entirely (0 %). Otherwise the
    // user's typed override (or the 15 % default) applies.
    const effMgmtPct = selfManaged ? 0 : (mgmtFeePct ?? DEFAULT_MGMT_PCT);
    const effCleaningMonthly = cleaningMonthly
      ?? Math.max(0, Math.round((grossAnnual / 12) * DEFAULT_CLEANING_PCT_OF_GROSS));
    const cleaningAnnual = effCleaningMonthly * 12;

    // Hand the live analysis (+ customised expenses + mortgage) to the
    // presentation route via localStorage, then open it in a new tab.
    const openPresentation = () => {
      if (!result) return;
      try {
        localStorage.setItem(
          "stayful_presentation",
          JSON.stringify({
            result,
            expenses: {
              platformPct: effPlatformPct,
              mgmtPct: effMgmtPct,
              cleaningMonthly: effCleaningMonthly,
              selfManaged,
            },
            mortgage: overheadMortgage ?? null,
          }),
        );
        window.open("/presentation", "_blank");
      } catch {
        // localStorage unavailable — ignore
      }
    };

    // Central helper — every Net Revenue figure on the page flows through this.
    const computeNet = (gross: number): number => {
      const platformAnnual = gross * (effPlatformPct / 100);
      const mgmtAnnual = gross * (effMgmtPct / 100);
      return Math.max(0, Math.round(gross - platformAnnual - mgmtAnnual - cleaningAnnual));
    };

    const totalMonthlyOverheads = (overheadMortgage ?? 0) + (overheadBills ?? 0) + (overheadOther ?? 0);
    const totalAnnualOverheads = totalMonthlyOverheads * 12;
    const computeProfit = (gross: number): number => computeNet(gross) - totalAnnualOverheads;

    const platformFees = Math.round(grossAnnual * (effPlatformPct / 100));
    const managementFees = Math.round(grossAnnual * (effMgmtPct / 100));
    const cleaningLaundry = cleaningAnnual;
    const totalOperatingCosts = platformFees + managementFees + cleaningLaundry;
    const stlNetAnnual = computeNet(grossAnnual);
    // Percentage labels for the Revenue Breakdown, kept in sync with the
    // adjustable expense inputs and the self-managed toggle.
    const cleaningPctLabel = grossAnnual > 0 ? Math.round((cleaningLaundry / grossAnnual) * 100) : 0;
    const totalOpsPctLabel = grossAnnual > 0 ? Math.round((totalOperatingCosts / grossAnnual) * 100) : 0;

    const ltlGrossAnnual = f.longLetGrossAnnual;
    const ltlAgentFees = Math.round(ltlGrossAnnual * 0.10);
    const ltlNetAnnual = ltlGrossAnnual - ltlAgentFees;

    const stlTrueAnnualProfit = stlNetAnnual - totalAnnualOverheads;
    const ltlTrueAnnualProfit = ltlNetAnnual - ((overheadMortgage ?? 0) * 12);
    const revDifference = stlTrueAnnualProfit - ltlTrueAnnualProfit;
    const revDifferenceMonthly = Math.round(revDifference / 12);
    const revDifferencePct = ltlTrueAnnualProfit > 0 ? Math.round((revDifference / ltlTrueAnnualProfit) * 100) : (ltlNetAnnual > 0 ? Math.round(((stlNetAnnual - ltlNetAnnual) / ltlNetAnnual) * 100) : 0);
    const profitDifference = revDifference;

    // Monthly occupancy with seasonal weighting
    const avgOcc = r.shortLet.occupancyRate;
    const totalWeight = SEASONAL_WEIGHTS.reduce((s, w) => s + w, 0);
    const monthlyOccupancy = storedMonthlyOcc ?? SEASONAL_WEIGHTS.map((w) =>
      Math.min(1, (avgOcc * 12 * w) / totalWeight)
    );

    // Net monthly for STL — apply the user's adjustable expense formula per
    // month. Cleaning is a flat monthly figure (not % of month's revenue) so
    // it deducts equally across all months.
    const stlMonthlyNet = r.shortLet.monthlyRevenue.map((rev) => {
      const platform = rev * (effPlatformPct / 100);
      const mgmt = rev * (effMgmtPct / 100);
      return Math.max(0, Math.round(rev - platform - mgmt - effCleaningMonthly));
    });
    const ltlMonthlyNet = Math.round(ltlNetAnnual / 12);

    // Peak months = top 3 by STL revenue, Low = bottom 3, Below LTL = months where STL < LTL
    const peakMonthCount = 3;
    const belowLtlCount = stlMonthlyNet.filter((net) => net < ltlMonthlyNet).length;

    // Best/worst month
    const bestMonthIdx = stlMonthlyNet.indexOf(Math.max(...stlMonthlyNet));
    const worstMonthIdx = stlMonthlyNet.indexOf(Math.min(...stlMonthlyNet));

    // Long-let monthly net baseline for badge logic
    const ltlMonthlyBaseline = Math.round((f.longLetGrossAnnual / 12) * 0.90);

    // Bottom 3 months by STL revenue (for "Below Average" badge)
    const sortedMonthIndices = [...Array(12).keys()].sort((a, b) => stlMonthlyNet[a] - stlMonthlyNet[b]);
    const bottom3Months = new Set(sortedMonthIndices.slice(0, 3));

    // Badge logic: based on STL's own seasonal variation (top 3 = Peak, bottom 3 = Low, rest = Average/no badge)
    const top3Months = new Set([...Array(12).keys()].sort((a, b) => stlMonthlyNet[b] - stlMonthlyNet[a]).slice(0, 3));

    const getMonthBadge = (i: number): { label: string; className: string } | null => {
      if (top3Months.has(i)) {
        return { label: "Peak", className: "bg-success/10 text-success" };
      }
      if (bottom3Months.has(i)) {
        return { label: "Low", className: "bg-destructive/10 text-destructive" };
      }
      return null;
    };

    // Demand scoring helper
    function demandLevel(count: number): {
      label: string;
      color: string;
    } {
      if (count >= 3) return { label: "High", color: "bg-success text-success-foreground" };
      if (count >= 1) return { label: "Moderate", color: "bg-warning text-warning-foreground" };
      return { label: "Low", color: "bg-destructive/10 text-destructive" };
    }

    const demandCategories = [
      {
        key: "hospitals" as const,
        label: "Healthcare Facilities",
        icon: Heart,
        iconBg: "bg-red-100",
        iconColor: "text-red-500",
        items: r.demandDrivers.hospitals,
      },
      {
        key: "universities" as const,
        label: "Educational Institutions",
        icon: GraduationCap,
        iconBg: "bg-blue-100",
        iconColor: "text-blue-500",
        items: r.demandDrivers.universities,
      },
      {
        key: "airports" as const,
        label: "Construction Projects",
        icon: HardHat,
        iconBg: "bg-amber-100",
        iconColor: "text-amber-600",
        items: r.demandDrivers.airports,
      },
      {
        key: "trainStations" as const,
        label: "Events & Entertainment",
        icon: PartyPopper,
        iconBg: "bg-purple-100",
        iconColor: "text-purple-500",
        items: r.demandDrivers.trainStations,
      },
    ];

    // Risk dimensions grouped
    const financialRisks = [
      { label: "Income Volatility", level: risk.incomeVolatility },
      { label: "Seasonality", level: risk.seasonality },
      { label: "Competition", level: risk.competition },
    ];
    const operationalRisks = [
      { label: "Setup Cost", level: risk.setupCost },
      { label: "Guest Damage", level: risk.guestDamage },
      { label: "Platform Dependency", level: risk.platformDependency },
    ];
    const complianceRisks = [
      { label: "Regulatory", level: risk.regulatory },
      { label: "Location Demand", level: risk.locationDemand },
    ];

    // Risk level to /100 score
    const riskToScore = (level: RiskLevel): number => {
      if (level === "low") return 25;
      if (level === "moderate") return 50;
      return 75;
    };

    // Overall risk on /100 scale (0 = low risk, 100 = high risk)
    const overallRiskScore = risk.overallScore * 10;
    const riskLabel = v.riskLevel === "low" ? "Low Risk" : v.riskLevel === "moderate" ? "Low-Medium Risk" : "High Risk";

    // Risk factor breakdown for 2x2 grid
    const riskFactors = [
      {
        name: "Revenue Consistency",
        score: riskToScore(risk.incomeVolatility),
        desc: "How stable and predictable the monthly revenue is throughout the year.",
      },
      {
        name: "Long-Term Comparison",
        score: riskToScore(risk.competition),
        desc: "How the short-term rental income compares to guaranteed long-term rental income.",
      },
      {
        name: "Seasonal Variance",
        score: riskToScore(risk.seasonality),
        desc: "The degree of fluctuation in bookings and revenue across different seasons.",
      },
      {
        name: "Market Demand",
        score: riskToScore(risk.locationDemand),
        desc: "Overall strength of booking demand drivers in your local area.",
      },
    ];

    // Direct booking score calculation
    const hospitals = r.demandDrivers.hospitals.length;
    const universities = r.demandDrivers.universities.length;
    const totalTransport = r.demandDrivers.trainStations.length + r.demandDrivers.busStations.length + r.demandDrivers.subwayStations.length;
    const totalEvents = r.nearbyEvents.totalEvents;
    const demandDriverCount = [hospitals > 0, universities > 0, totalTransport > 0, totalEvents > 0].filter(Boolean).length;

    let bookingScore = 0;
    const bookingFactors: { label: string; icon: React.ElementType; iconBg: string; iconColor: string; detail: string; scoreLbl: string }[] = [];

    const hospScore = hospitals > 0 ? 15 : 0;
    bookingScore += hospScore;
    bookingFactors.push({ label: "Hospitals & Medical", icon: Heart, iconBg: "bg-red-100", iconColor: "text-red-500", detail: `${hospitals} nearby`, scoreLbl: hospScore >= 10 ? "High" : hospScore > 0 ? "Medium" : "Low" });

    const uniScore = universities > 0 ? 15 : 0;
    bookingScore += uniScore;
    bookingFactors.push({ label: "Universities & Education", icon: GraduationCap, iconBg: "bg-blue-100", iconColor: "text-blue-500", detail: `${universities} nearby`, scoreLbl: uniScore >= 10 ? "High" : uniScore > 0 ? "Medium" : "Low" });

    const transportScore = totalTransport >= 3 ? 20 : totalTransport >= 1 ? 12 : 0;
    bookingScore += transportScore;
    bookingFactors.push({ label: "Construction Projects", icon: HardHat, iconBg: "bg-amber-100", iconColor: "text-amber-600", detail: `${totalTransport} nearby`, scoreLbl: transportScore >= 15 ? "High" : transportScore > 0 ? "Medium" : "Low" });

    const eventScore = totalEvents >= 100 ? 25 : totalEvents >= 50 ? 15 : totalEvents > 0 ? 5 : 0;
    bookingScore += eventScore;
    bookingFactors.push({ label: "Events & Conferences", icon: PartyPopper, iconBg: "bg-purple-100", iconColor: "text-purple-500", detail: `${totalEvents} events`, scoreLbl: eventScore >= 15 ? "High" : eventScore > 0 ? "Medium" : "Low" });

    const driverBonus = demandDriverCount >= 3 ? 10 : demandDriverCount >= 2 ? 5 : 0;
    bookingScore += driverBonus;
    bookingScore += 15; // base

    const bookingRating = bookingScore >= 80 ? "Excellent" : bookingScore >= 60 ? "Strong" : bookingScore >= 40 ? "Good" : "Limited";
    const bookingScoreColor = bookingScore >= 60 ? "#64a064" : bookingScore >= 40 ? "#c8b464" : "#b45050";

    // Demand drivers narrative
    const nearbyTypes: string[] = [];
    if (hospitals > 0) nearbyTypes.push("hospitals");
    if (universities > 0) nearbyTypes.push("universities");
    if (totalTransport > 0) nearbyTypes.push("transport hubs");
    if (totalEvents > 30) nearbyTypes.push("event venues");

    const guestTypes: string[] = [];
    if (hospitals > 0) guestTypes.push("families visiting patients", "medical professionals");
    if (universities > 0) guestTypes.push("students", "visiting academics");
    if (totalTransport > 0) guestTypes.push("business travellers", "contractors");
    if (totalEvents > 30) guestTypes.push("event attendees");
    if (guestTypes.length === 0) guestTypes.push("leisure travellers", "weekend visitors");

    const narrative = `Your ${r.property.bedrooms}-bedroom property accommodating ${r.property.guests} guests is well-positioned to attract ${guestTypes.slice(0, 3).join(", ")}${nearbyTypes.length > 0 ? ` based on nearby ${nearbyTypes.join(", ")}` : ""}. The local area provides ${demandDriverCount >= 3 ? "strong" : demandDriverCount >= 2 ? "moderate" : "emerging"} demand diversity which supports consistent occupancy throughout the year.`;

    // Y3 extra monthly profit from direct bookings (save 15% platform fees on 50% of bookings)
    const y3ExtraMonthlyProfit = Math.round((grossAnnual * 0.5 * 0.15) / 12);

    // Current active tab info for progress indicator
    // The FAQ is a Stayful management-service pitch, so it has no place on a
    // customer's own funnel — see the section itself below.
    // Batch 17: a Project deal's Full analysis carries our estimate of the works.
    const reportProject = parseReportProject(result?.project);
    const visibleTabs = TAB_SECTIONS
      .filter((tab) => tab.id !== "project" || reportProject)
      .filter((tab) => tab.id !== "deal" || result?.deal || result?.secondOpinion || result?.enhancedNotice)
      // The registers only exist on reports run since PropertyData supplied them.
      .filter((tab) => tab.id !== "due-diligence" || result?.dueDiligence || result?.epc || result?.councilTax || result?.growth)
      .filter((tab) => tab.id !== "faq" || !funnel);
    const activeTabIndex = visibleTabs.findIndex((t) => t.id === activeTab);
    const activeTabInfo = activeTabIndex >= 0 ? { ...visibleTabs[activeTabIndex], num: activeTabIndex + 1 } : undefined;
    const sidebarWidth = sidebarCollapsed ? 48 : 200;

    // Average rating and reviews from comparables
    const allComps = r.shortLet.comparables;
    const hasComparables = allComps.length > 0;
    // User-filtered subset: all comps minus the ones the user excluded via
    // the per-card Exclude button. Every aggregate below derives from this
    // subset so the UI updates live as the user curates.
    const includedComps = allComps.filter((_, i) => !excludedComps.has(i));
    const hasIncluded = includedComps.length > 0;
    const comps = includedComps;

    // "Top" badge: the comps the user kept whose revenue is in their top 25%
    // (the same interpolated P75 the Beat box and the PDF use).
    const topCut = comps.length >= MIN_TOP_BADGE_LISTINGS ? topQuarterThreshold(comps.map((c) => c.annualRevenue)) : null;

    // Shared with the lead-qualification rules so the saturation figure a
    // customer sets a threshold against is the figure shown here.
    const avgRating = averageRating(comps) ?? 0;
    const avgReviews = averageReviewCount(comps) ?? 0;
    const compsWithAge = comps.filter((c) => c.listingAge > 0);
    const avgListingAge = compsWithAge.length > 0 ? Math.round(compsWithAge.reduce((s, c) => s + c.listingAge, 0) / compsWithAge.length * 10) / 10 : 0;

    // Full pool averages (filtered comps) for Decision Engine "Match" box
    const poolAvgAdr = hasIncluded ? Math.round(comps.reduce((s, c) => s + c.averageDailyRate, 0) / comps.length) : r.shortLet.averageDailyRate;
    const poolAvgOccupancy = hasIncluded ? comps.reduce((s, c) => s + c.occupancyRate, 0) / comps.length : r.shortLet.occupancyRate;
    const poolAvgRevenue = hasIncluded ? Math.round(comps.reduce((s, c) => s + c.annualRevenue, 0) / comps.length) : r.shortLet.annualRevenue;

    // Decision Engine "Beat" box: where the top 25% of the kept comps start,
    // per metric (P75) — one definition across the page and the PDF.
    const beat = beatTargets(comps);
    const beatAvgAdr = beat?.nightly ?? 0;
    const beatAvgOccupancy = beat?.occupancy ?? 0;
    const beatAvgRevenue = beat?.revenue ?? 0;

    // "Your Filtered Estimate" — mirrors the V4 PMI "Expected revenue" headline
    // when no comps are excluded (snap behaviour, so the first impression
    // shows identical numbers in both columns). As soon as the user removes
    // any comp it switches to the arithmetic MEAN of the kept comps across
    // annualRevenue / ADR / occupancy. If the user excludes every comp, all
    // filtered values collapse to 0.
    //
    // Net revenue is now user-adjustable — see computeNet helper above, which
    // subtracts platform %, management % and cleaning £/month from gross.
    // Both hero columns and every downstream section share the same helper.
    const excludedCount = allComps.length - includedComps.length;
    const hasFilters = excludedCount > 0;
    const topGross = r.shortLet.annualRevenue;
    const topAdr = r.shortLet.averageDailyRate;
    const topOcc = r.shortLet.occupancyRate;
    const topNet = computeNet(topGross);

    let filteredGross: number;
    let filteredAdr: number;
    let filteredOcc: number;
    if (!hasIncluded) {
      // All comps excluded (or no comps at all).
      filteredGross = 0;
      filteredAdr = 0;
      filteredOcc = 0;
    } else if (!hasFilters) {
      // No user filter yet — snap to V4 PMI Expected revenue values so
      // both columns read identically on first load.
      filteredGross = topGross;
      filteredAdr = topAdr;
      filteredOcc = topOcc;
    } else {
      // At least one comp excluded — recompute from the kept-comps mean.
      // Mean of 1 kept comp = that single comp's values (matches user spec).
      filteredGross = Math.round(includedComps.reduce((s, c) => s + c.annualRevenue, 0) / includedComps.length);
      filteredAdr = Math.round(includedComps.reduce((s, c) => s + c.averageDailyRate, 0) / includedComps.length);
      filteredOcc = includedComps.reduce((s, c) => s + c.occupancyRate, 0) / includedComps.length;
    }
    const filteredNet = computeNet(filteredGross);
    // Kept for the Section 2 banner wording that references it downstream.
    const filteredEstimate = filteredGross;

    // 36-month growth chart data
    const growthData = Array.from({ length: 36 }, (_, i) => {
      const month = i + 1;
      const directPct = Math.min(0.5, (month / 36) * 0.5);
      const monthlyGross = grossAnnual / 12;
      const platformFeeRate = 0.15 * (1 - directPct);
      const revenue = monthlyGross * (1 - platformFeeRate - (effMgmtPct / 100) - 0.18);
      const expenses = totalMonthlyOverheads;
      return {
        month: `M${month}`,
        Revenue: Math.round(revenue),
        Expenses: Math.round(expenses),
        Profit: Math.round(revenue - expenses),
      };
    });

    // Data sources list removed — replaced by FAQ section

    return (
      <>
      {showPresentation && (
        <Presentation data={r} onClose={() => setShowPresentation(false)} />
      )}
      <main className="min-h-screen bg-background">
        {/* ─── LEFT SIDEBAR ─────────────────────────────────── */}
        <aside
          className={`fixed left-0 top-0 z-40 h-full border-r border-border bg-card transition-all duration-300 ${
            sidebarCollapsed ? "w-12" : "w-[200px]"
          }`}
        >
          {/* Sidebar header */}
          <div className={`flex items-center border-b border-border ${sidebarCollapsed ? "justify-center px-2 py-3" : "justify-between px-4 py-3"}`}>
            {!sidebarCollapsed && (
              <BrandMark
                funnel={funnel} width={100} height={32} className="h-7 w-auto" priority
              />
            )}
            <button
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Nav items */}
          <nav className="flex-1 overflow-y-auto py-2">
            {visibleTabs.map((tab) => {
              const TabIcon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => scrollToSection(tab.id)}
                  className={`flex w-full items-center gap-3 transition-colors ${
                    sidebarCollapsed ? "justify-center px-2 py-2.5" : "px-4 py-2.5"
                  } ${
                    isActive
                      ? "bg-primary/10 text-primary font-semibold border-r-2 border-primary"
                      : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                  }`}
                  title={sidebarCollapsed ? tab.label : undefined}
                >
                  <TabIcon className={`h-4 w-4 shrink-0 ${isActive ? "text-primary" : ""}`} />
                  {!sidebarCollapsed && (
                    <span className="text-sm truncate">{tab.label}</span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Presentation view — opens the branded slide deck in a new tab.
              Batch 21 (C2): members only; /presentation is Stayful's own deck. */}
          {!funnel && (
          <div className={`border-t border-border ${sidebarCollapsed ? "px-2 py-3" : "px-4 py-3"}`}>
            <button
              type="button"
              onClick={openPresentation}
              title={sidebarCollapsed ? "Presentation view" : undefined}
              className={`flex w-full items-center gap-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors ${
                sidebarCollapsed ? "justify-center px-2 py-2.5" : "px-3 py-2.5"
              }`}
            >
              <Monitor className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && (
                <span className="text-sm font-medium truncate">Presentation view</span>
              )}
            </button>
          </div>
          )}

          {/* Progress at bottom */}
          <div className={`border-t border-border ${sidebarCollapsed ? "px-2 py-3" : "px-4 py-3"}`}>
            {!sidebarCollapsed && (
              <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Progress</p>
            )}
            <div className="flex items-center gap-2">
              {!sidebarCollapsed && (
                <span className="text-xs font-semibold text-foreground whitespace-nowrap">
                  {activeTabInfo ? `${activeTabInfo.num} of ${visibleTabs.length}` : ""}
                </span>
              )}
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-success transition-all duration-300"
                  style={{ width: `${activeTabInfo ? (activeTabInfo.num / visibleTabs.length) * 100 : 0}%` }}
                />
              </div>
            </div>
          </div>
        </aside>

        {/* ─── MAIN CONTENT AREA ────────────────────────────── */}
        <div
          className="transition-all duration-300"
          style={{ marginLeft: sidebarWidth }}
        >
          {/* Top header with action buttons */}
          <div className="flex items-center justify-end gap-2 px-6 py-3 border-b border-border bg-card/50">
            {backHref && (
              <Link href={backHref} className="mr-auto inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {returnLabel(backHref)}
              </Link>
            )}
            <Button variant="secondary" size="sm" onClick={handleReset}>
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              New Analysis
            </Button>
          </div>

          <div className="px-6 py-8 pb-28 max-w-5xl mx-auto">

          {/* ══════════════════════════════════════════════════════════
              Section 1: Overview
              ══════════════════════════════════════════════════════════ */}
          <section id="overview" ref={setSectionRef("overview")} className="mb-12">
            {/* Green Hero Card */}
            <div className="rounded-xl bg-primary p-6 text-primary-foreground">
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  <span className="text-sm font-medium">Analysis Complete</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-primary-foreground/40 text-primary-foreground hover:bg-primary-foreground/10 bg-transparent"
                  disabled={pdfLoading}
                  onClick={async () => {
                    if (!result) return;
                    setPdfLoading(true);
                    try {
                      const res = await fetch(reportPdfUrl(funnel), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          ...result,
                          // Mirror the on-screen "Customise expenses" panel so
                          // the PDF matches the report — including a removed
                          // management fee when self-managing.
                          expenses: {
                            platformPct: effPlatformPct,
                            mgmtPct: effMgmtPct,
                            cleaningMonthly: effCleaningMonthly,
                            selfManaged,
                          },
                          // Batch 17: the reader's own locked figures on a Project deal, for their copy only.
                          projectMine: savedAnalysis?.projectMine ?? undefined,
                          setup: setupSnapshotRef.current
                            ? {
                                furnishing: setupSnapshotRef.current.furnishing,
                                bedrooms: setupSnapshotRef.current.bedrooms,
                                items: setupSnapshotRef.current.items,
                              }
                            : undefined,
                        }),
                      });
                      if (!res.ok) throw new Error("PDF generation failed");
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `${(funnel ? funnelLabel(funnel) : "Stayful").replace(/[^A-Za-z0-9]+/g, "_")}_Property_Analysis.pdf`;
                      a.click();
                      URL.revokeObjectURL(url);
                    } catch {
                      // silently fail — user sees button re-enable
                    } finally {
                      setPdfLoading(false);
                    }
                  }}
                >
                  {pdfLoading ? "Generating report…" : "↓ Download as PDF"}
                </Button>
              </div>
              {/* Property title — centered above the two estimate columns */}
              <div className="mb-6 text-center">
                <h1 className="text-2xl font-bold">{r.property.address}</h1>
                <p className="mt-1 text-sm text-primary-foreground/80">
                  {r.property.bedrooms} bed &middot; Sleeps {r.property.guests}
                </p>
                {r.sourceListing && (
                  <a
                    href={r.sourceListing.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs text-primary-foreground/80 underline-offset-2 hover:underline"
                  >
                    From {r.sourceListing.source === "onthemarket" ? "OnTheMarket" : r.sourceListing.source === "rightmove" ? "Rightmove" : r.sourceListing.source === "airbnb" ? "Airbnb" : r.sourceListing.source}
                    {r.sourceListing.price ? ` · ${gbp(r.sourceListing.price.amount)}${r.sourceListing.price.period === "pcm" ? " pcm" : ""}` : ""}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
                {savedAnalysis?.analysedAt && analysedBeforeToday(savedAnalysis.analysedAt) && (
                  <p className="mt-1 text-xs text-primary-foreground/80">Analysed on {ukLongDate(savedAnalysis.analysedAt)}</p>
                )}
                {r.reportId && (
                  <p className="mt-1 text-xs text-primary-foreground/70">
                    Saved to <Link href={listing?.checkedListingId ? `/my-deals?focus=l-${encodeURIComponent(listing.checkedListingId)}` : "/my-deals?tab=reports"} className="underline-offset-2 hover:underline">My deals</Link>
                  </p>
                )}
              </div>

              {grossAnnual > 0 ? (
                <>
                  {/* Two estimate columns — side-by-side on lg, stacked on mobile.
                      Mobile: natural vertical stack (Top, then Filtered, then EPV).
                      Desktop: grid with a vertical divider between the two columns. */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-0 lg:divide-x lg:divide-primary-foreground/15">
                    {/* ── Expected revenue (V4 headline — unaffected by exclusions) ── */}
                    <div className="lg:pr-8">
                      <p className="text-xs text-primary-foreground/70 uppercase tracking-wider">Expected revenue</p>
                      <p className="text-sm text-primary-foreground/80 mb-3">
                        What a well-run listing like this can expect to earn here
                      </p>
                      <p className="text-3xl font-bold leading-tight">
                        {gbp(topGross)}{" "}
                        <span className="text-base font-normal text-primary-foreground/80">{gbp(Math.round(topGross / 12))}/mo</span>
                      </p>
                      <p className="mt-4 text-xs text-primary-foreground/70 uppercase tracking-wider">Net Revenue</p>
                      <p className="text-3xl font-bold leading-tight">
                        {gbp(topNet)}{" "}
                        <span className="text-base font-normal text-primary-foreground/80">{gbp(Math.round(topNet / 12))}/mo</span>
                      </p>
                      <p className="mt-2 text-[11px] text-primary-foreground/70 leading-relaxed max-w-xs">
                        After booking platform fees, cleaning, laundry and property management
                      </p>
                      <div className="mt-4 flex items-start gap-6">
                        <div>
                          <p className="text-[11px] text-primary-foreground/70 uppercase tracking-wider">ADR</p>
                          <p className="mt-0.5 text-xl font-bold">{gbp(topAdr)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-primary-foreground/70 uppercase tracking-wider">Occupancy</p>
                          <p className="mt-0.5 text-xl font-bold">{pct(topOcc)}</p>
                        </div>
                      </div>
                    </div>

                    {/* ── Your Filtered Estimate (mean of kept comps; snaps to Top at 0 excluded) ── */}
                    <div className="lg:pl-8">
                      <p className="text-xs text-primary-foreground/70 uppercase tracking-wider">Your Filtered Estimate</p>
                      <p className="text-sm text-primary-foreground/80 mb-3">
                        {!hasIncluded
                          ? `All ${allComps.length} comps excluded — reset filters to restore`
                          : "Average of comps you kept"}
                      </p>
                      <p className="text-3xl font-bold leading-tight">
                        {gbp(filteredGross)}
                        {filteredGross > 0 && (
                          <>
                            {" "}
                            <span className="text-base font-normal text-primary-foreground/80">{gbp(Math.round(filteredGross / 12))}/mo</span>
                          </>
                        )}
                      </p>
                      <p className="mt-4 text-xs text-primary-foreground/70 uppercase tracking-wider">Net Revenue</p>
                      <p className="text-3xl font-bold leading-tight">
                        {gbp(filteredNet)}
                        {filteredNet > 0 && (
                          <>
                            {" "}
                            <span className="text-base font-normal text-primary-foreground/80">{gbp(Math.round(filteredNet / 12))}/mo</span>
                          </>
                        )}
                      </p>
                      <p className="mt-2 text-[11px] text-primary-foreground/70 leading-relaxed max-w-xs">
                        After booking platform fees, cleaning, laundry and property management
                      </p>
                      <div className="mt-4 flex items-start gap-6">
                        <div>
                          <p className="text-[11px] text-primary-foreground/70 uppercase tracking-wider">ADR</p>
                          <p className="mt-0.5 text-xl font-bold">{gbp(filteredAdr)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-primary-foreground/70 uppercase tracking-wider">Occupancy</p>
                          <p className="mt-0.5 text-xl font-bold">{pct(filteredOcc)}</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <EarningsRangeStrip
                    annual={earningsRange.annual}
                    estimate={topGross}
                    revenues={allComps.map((c) => c.annualRevenue)}
                    trend={localTrend}
                  />

                  {/* ── Centered property value range block under both columns ── */}
                  {r.propertyValuation && (() => {
                    const point = r.propertyValuation.estimatedValue;
                    const lower = r.propertyValuation.valuationRangeLow || point;
                    const upper = r.propertyValuation.valuationRangeHigh || point;
                    return (
                      <div className="mt-6 border-t border-primary-foreground/15 pt-6 text-center">
                        <p className="text-xs text-primary-foreground/70 uppercase tracking-wider">Est. Property Value Range</p>
                        <div className="mt-3 flex items-center justify-center gap-3">
                          <div className="text-center">
                            <p className="text-[10px] text-primary-foreground/50 uppercase tracking-wider mb-0.5">Lower estimate</p>
                            <p className="text-xl font-semibold" style={{ color: "rgba(255,255,255,0.65)" }}>{gbp(lower)}</p>
                          </div>
                          <div className="flex-1" style={{ maxWidth: 120, height: 3, borderRadius: 2, background: "linear-gradient(to right, rgba(255,255,255,0.25), rgba(255,255,255,0.65))" }} />
                          <div className="text-center">
                            <p className="text-[10px] text-primary-foreground/50 uppercase tracking-wider mb-0.5">Upper estimate</p>
                            <p className="text-2xl font-bold text-primary-foreground">{gbp(upper)}</p>
                          </div>
                        </div>
                        <p className="mt-2 text-primary-foreground/30" style={{ fontSize: 10 }}>
                          Point estimate {gbp(point)}
                          {r.propertyValuation.confidence ? ` · ${r.propertyValuation.confidence} confidence` : ""}
                          {typeof r.propertyValuation.margin === "number"
                            ? " · the range is PropertyData's own margin for this postcode"
                            : " · the range is ±15% around the estimate"}
                        </p>
                        <p className="mt-1 text-[11px] text-primary-foreground/60">Source: PropertyData</p>
                      </div>
                    );
                  })()}

                  {/* Refinement tagline */}
                  <p className="mt-4 text-center text-sm italic text-primary-foreground/75">
                    Refine your competition data for a more direct, accurate analysis of this property&apos;s income potential
                  </p>

                  {/* ── Customise expenses — user-adjustable net-revenue formula ── */}
                  <div className="mt-5 border-t border-primary-foreground/15 pt-4">
                    <button
                      type="button"
                      onClick={() => setExpensesExpanded((v) => !v)}
                      className="flex w-full items-center justify-center gap-2 text-xs font-medium text-primary-foreground/80 hover:text-primary-foreground transition-colors"
                      aria-expanded={expensesExpanded}
                    >
                      {expensesExpanded ? "Hide" : "Estimate"} profit
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expensesExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>
                    {expensesExpanded && (
                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {/* Platform fee % */}
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-primary-foreground/70">
                            Booking platform fees
                          </label>
                          <div className="mt-1 flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={0.5}
                              value={platformFeePct ?? effPlatformPct}
                              onChange={(e) => {
                                const v = e.target.value.trim();
                                if (v === "") { setPlatformFeePct(null); return; }
                                const n = Number(v);
                                if (Number.isFinite(n) && n >= 0 && n <= 100) setPlatformFeePct(n);
                              }}
                              className="w-16 rounded-md border border-primary-foreground/30 bg-primary-foreground/10 px-2 py-1 text-sm font-semibold text-primary-foreground outline-none focus:border-primary-foreground/60"
                            />
                            <span className="text-sm text-primary-foreground/80">%</span>
                          </div>
                          <p className="mt-1 text-[11px] text-primary-foreground/60">
                            {gbp(Math.round(grossAnnual * (effPlatformPct / 100) / 12))}/mo · {gbp(Math.round(grossAnnual * (effPlatformPct / 100)))}/yr
                          </p>
                        </div>

                        {/* Management fee % — with a self-managed toggle that
                            removes the fee entirely from every net figure. */}
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-primary-foreground/70">
                            Management fees
                          </label>
                          <div className="mt-1 flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={0.5}
                              disabled={selfManaged}
                              value={selfManaged ? 0 : (mgmtFeePct ?? effMgmtPct)}
                              onChange={(e) => {
                                const v = e.target.value.trim();
                                if (v === "") { setMgmtFeePct(null); return; }
                                const n = Number(v);
                                if (Number.isFinite(n) && n >= 0 && n <= 100) setMgmtFeePct(n);
                              }}
                              className="w-16 rounded-md border border-primary-foreground/30 bg-primary-foreground/10 px-2 py-1 text-sm font-semibold text-primary-foreground outline-none focus:border-primary-foreground/60 disabled:opacity-40"
                            />
                            <span className="text-sm text-primary-foreground/80">%</span>
                          </div>
                          <p className="mt-1 text-[11px] text-primary-foreground/60">
                            {selfManaged
                              ? "No management fee applied"
                              : `${gbp(Math.round(grossAnnual * (effMgmtPct / 100) / 12))}/mo · ${gbp(Math.round(grossAnnual * (effMgmtPct / 100)))}/yr`}
                          </p>
                          <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-primary-foreground/80">
                            <input
                              type="checkbox"
                              checked={selfManaged}
                              onChange={(e) => setSelfManaged(e.target.checked)}
                              className="h-3.5 w-3.5 cursor-pointer accent-primary-foreground"
                            />
                            I&apos;ll self-manage (no fee)
                          </label>
                        </div>

                        {/* Cleaning & laundry £ per month */}
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-primary-foreground/70">
                            Cleaning &amp; laundry
                          </label>
                          <div className="mt-1 flex items-center gap-1">
                            <span className="text-sm text-primary-foreground/80">£</span>
                            <input
                              type="number"
                              min={0}
                              step={10}
                              value={cleaningMonthly ?? effCleaningMonthly}
                              onChange={(e) => {
                                const v = e.target.value.trim();
                                if (v === "") { setCleaningMonthly(null); return; }
                                const n = Number(v);
                                if (Number.isFinite(n) && n >= 0) setCleaningMonthly(Math.round(n));
                              }}
                              className="w-24 rounded-md border border-primary-foreground/30 bg-primary-foreground/10 px-2 py-1 text-sm font-semibold text-primary-foreground outline-none focus:border-primary-foreground/60"
                            />
                            <span className="text-sm text-primary-foreground/80">/mo</span>
                          </div>
                          <p className="mt-1 text-[11px] text-primary-foreground/60">
                            × 12 = {gbp(cleaningAnnual)}/yr
                          </p>
                        </div>
                      </div>
                    )}
                    {/* ── Overhead inputs (bills, mortgage, other) ── */}
                    {expensesExpanded && (
                      <div className="mt-4 border-t border-primary-foreground/15 pt-4">
                        <p className="mb-3 text-center text-xs font-medium text-primary-foreground/80">Your monthly overheads</p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          {/* Mortgage / Rent */}
                          <div className="rounded-lg bg-primary-foreground/10 p-3">
                            <label className="text-[11px] font-medium text-primary-foreground/70">
                              Mortgage / Rent
                            </label>
                            <div className="mt-1 flex items-center gap-1">
                              <span className="text-sm text-primary-foreground/80">£</span>
                              <input
                                type="number"
                                min={0}
                                step={50}
                                value={overheadMortgage ?? ""}
                                placeholder="0"
                                onChange={(e) => {
                                  const v = e.target.value.trim();
                                  if (v === "") { setOverheadMortgage(null); return; }
                                  const n = Number(v);
                                  if (Number.isFinite(n) && n >= 0) setOverheadMortgage(Math.round(n));
                                }}
                                className="w-24 rounded-md border border-primary-foreground/30 bg-primary-foreground/10 px-2 py-1 text-sm font-semibold text-primary-foreground outline-none focus:border-primary-foreground/60"
                              />
                              <span className="text-sm text-primary-foreground/80">/mo</span>
                            </div>
                          </div>
                          {/* Bills */}
                          <div className="rounded-lg bg-primary-foreground/10 p-3">
                            <label className="text-[11px] font-medium text-primary-foreground/70">
                              Bills (council tax, utilities, broadband)
                            </label>
                            <div className="mt-1 flex items-center gap-1">
                              <span className="text-sm text-primary-foreground/80">£</span>
                              <input
                                type="number"
                                min={0}
                                step={10}
                                value={overheadBills ?? ""}
                                placeholder="0"
                                onChange={(e) => {
                                  const v = e.target.value.trim();
                                  if (v === "") { setOverheadBills(null); return; }
                                  const n = Number(v);
                                  if (Number.isFinite(n) && n >= 0) setOverheadBills(Math.round(n));
                                }}
                                className="w-24 rounded-md border border-primary-foreground/30 bg-primary-foreground/10 px-2 py-1 text-sm font-semibold text-primary-foreground outline-none focus:border-primary-foreground/60"
                              />
                              <span className="text-sm text-primary-foreground/80">/mo</span>
                            </div>
                          </div>
                          {/* Other */}
                          <div className="rounded-lg bg-primary-foreground/10 p-3">
                            <label className="text-[11px] font-medium text-primary-foreground/70">
                              Other / miscellaneous
                            </label>
                            <div className="mt-1 flex items-center gap-1">
                              <span className="text-sm text-primary-foreground/80">£</span>
                              <input
                                type="number"
                                min={0}
                                step={10}
                                value={overheadOther ?? ""}
                                placeholder="0"
                                onChange={(e) => {
                                  const v = e.target.value.trim();
                                  if (v === "") { setOverheadOther(null); return; }
                                  const n = Number(v);
                                  if (Number.isFinite(n) && n >= 0) setOverheadOther(Math.round(n));
                                }}
                                className="w-24 rounded-md border border-primary-foreground/30 bg-primary-foreground/10 px-2 py-1 text-sm font-semibold text-primary-foreground outline-none focus:border-primary-foreground/60"
                              />
                              <span className="text-sm text-primary-foreground/80">/mo</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ── True Profit display ── */}
                    {expensesExpanded && totalMonthlyOverheads > 0 && (
                      <div className="mt-4 border-t border-primary-foreground/15 pt-4">
                        <p className="mb-3 text-center text-xs font-medium text-primary-foreground/80">Your true profit (after all overheads)</p>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div className="rounded-lg bg-primary-foreground/10 p-4 text-center">
                            <p className="text-[11px] font-medium text-primary-foreground/70 mb-1">Expected profit</p>
                            <p className="text-2xl font-bold text-primary-foreground">
                              {gbp(computeProfit(topGross))}
                              <span className="text-sm font-normal text-primary-foreground/60">/yr</span>
                            </p>
                            <p className="mt-1 text-sm text-primary-foreground/80">
                              {gbp(Math.round(computeProfit(topGross) / 12))}/mo
                            </p>
                            <p className="mt-2 text-[10px] text-primary-foreground/50">
                              Net {gbp(computeNet(topGross))} − Overheads {gbp(totalAnnualOverheads)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-primary-foreground/10 p-4 text-center">
                            <p className="text-[11px] font-medium text-primary-foreground/70 mb-1">Your Filtered Profit</p>
                            <p className="text-2xl font-bold text-primary-foreground">
                              {gbp(computeProfit(filteredGross))}
                              <span className="text-sm font-normal text-primary-foreground/60">/yr</span>
                            </p>
                            <p className="mt-1 text-sm text-primary-foreground/80">
                              {gbp(Math.round(computeProfit(filteredGross) / 12))}/mo
                            </p>
                            <p className="mt-2 text-[10px] text-primary-foreground/50">
                              Net {gbp(computeNet(filteredGross))} − Overheads {gbp(totalAnnualOverheads)}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {expensesExpanded && (
                      <p className="mt-3 text-center text-[11px] text-primary-foreground/60">
                        Your inputs flow through to both Net Revenue figures and the Revenue Breakdown &amp; Profit Calculator sections.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-center">
                  <p className="text-sm text-primary-foreground/80">Limited market data available</p>
                  <p className="text-xs text-primary-foreground/60 mt-1">
                    {funnel ? `Get in touch with ${funnelLabel(funnel)} for a personalised estimate` : "Book a call with Stayful for a personalised estimate"}
                  </p>
                </div>
              )}
            </div>

            {/* Estimate setup costs — collapsible calculator */}
            <div className="mt-6">
              <SetupCalculator
                defaultBedrooms={r.property.bedrooms}
                propertyAddress={r.property.address}
                onSnapshot={(snap) => { setupSnapshotRef.current = snap; }}
              />
            </div>

            {/* Is this information accurate? — data-source confidence panel */}
            <div className="mt-6">
              <AccuracyPanel />
            </div>

            {/* Presentation view CTA banner. Batch 21 (C2): members only; the deck is Stayful's. */}
            {!funnel && (
            <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5 rounded-xl bg-primary p-6 sm:p-7">
              <div>
                <p className="text-base font-semibold text-primary-foreground" style={{ marginBottom: 6 }}>
                  See this report as a presentation
                </p>
                <p className="text-[13px] text-primary-foreground/60">
                  Turn this analysis into a branded, editable presentation you can walk through or save as a PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={openPresentation}
                className="shrink-0 whitespace-nowrap rounded-lg px-5 py-3 text-[13px] font-bold text-primary"
                style={{ background: "#B9D5C6", border: "none", cursor: "pointer" }}
              >
                Presentation view →
              </button>
            </div>
            )}
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 1a: The Project (Batch 17: a Project deal's works)
              ══════════════════════════════════════════════════════════ */}
          {reportProject && (
            <section id="project" ref={setSectionRef("project")} className="mb-12">
              <SectionHeading icon={Wrench} title="The Project" subtitle="The works it needs, the value after them and the money a project takes, from our estimate of this deal." />
              <ProjectReportPanel project={reportProject} mine={savedAnalysis?.projectMine ?? null} />
            </section>
          )}

          {/* ══════════════════════════════════════════════════════════
              Section 1b: The Deal (listing links)
              ══════════════════════════════════════════════════════════ */}
          {(r.deal || r.secondOpinion || r.enhancedNotice || (savedAnalysis?.pmi && r.reportId)) && (
            <section id="deal" ref={setSectionRef("deal")} className="mb-12">
              <SectionHeading
                icon={Calculator}
                title={r.deal?.kind === "rent-to-rent" ? "The Deal: Rent-to-Rent" : "The Deal: If You Bought It"}
                subtitle={
                  r.deal?.basis === "asking-price"
                    ? "Yield, cash needed and cashflow on the asking price, with a reverse calculator for your offer."
                    : r.deal?.basis === "advertised-rent"
                      ? "Monthly margin after rent and running costs, breakeven occupancy and the most you could pay."
                      : "Yield and cashflow on the estimated property value. Paste a listing link to use a real asking price."
                }
              />
              <div className="space-y-6">
                {r.deal && (
                  <DealPanel deal={r.deal} grossRevenue={r.shortLet.annualRevenue} adr={r.shortLet.averageDailyRate} bedrooms={r.property.bedrooms} futureValue={r.futureValue ?? null} />
                )}
                {r.deal && r.cashflow && r.cashflow.length === 12 && (
                  <CashflowChart
                    monthlyRevenue={r.shortLet.monthlyRevenue}
                    fixedPcm={r.deal.kind === "rent-to-rent" ? r.deal.advertisedRentPcm : r.deal.mortgageMonthly}
                    fixedLabel={r.deal.kind === "rent-to-rent" ? "rent" : r.deal.mortgageType === "repayment" ? "mortgage" : "interest-only mortgage"}
                    billsPcm={r.deal.billsPcm}
                  />
                )}
                {r.secondOpinion && <SecondOpinionCard ours={r.shortLet.annualRevenue} oursMonthly={r.shortLet.monthlyRevenue} opinion={r.secondOpinion} oursLabel={funnel ? `${funnelLabel(funnel)} estimate` : "Stayful estimate"} />}
                {/* An enhanced report that came back without its second
                    opinion says so here rather than looking like a standard
                    one. The charge already reflects what actually ran. */}
                {!r.secondOpinion && r.enhancedNotice && (
                  <div className="rounded-xl border border-border bg-muted/40 p-4">
                    <p className="text-sm font-semibold text-foreground">{r.enhancedNotice.headline}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{r.enhancedNotice.message}</p>
                  </div>
                )}
                {/* A Full analysis without PMI's opinion can add it later, at the add-on price only. */}
                {!r.secondOpinion && savedAnalysis?.pmi && r.reportId && <PmiAddonCard reportId={r.reportId} label={savedAnalysis.pmi} note={savedAnalysis.pmiNote ?? null} topUp={Boolean(savedAnalysis.pmiTopUp)} />}
              </div>
            </section>
          )}

          {/* ══════════════════════════════════════════════════════════
              Section 2: Comparables
              ══════════════════════════════════════════════════════════ */}
          <section id="comparables" ref={setSectionRef("comparables")} className="mb-12">
            <SectionHeading
              icon={MapPin}
              title={r.dataQuality?.comparablesFound ? `${r.dataQuality.comparablesFound} Comparable Properties Analysed` : (hasComparables ? `${r.shortLet.comparables.length} Comparable Properties Analysed` : "Market Analysis")}
              subtitle={`Similar ${r.property.bedrooms}-bedroom properties accommodating ${r.property.guests} guests within your area.${r.dataQuality?.searchBroadened ? ` Search broadened to ${r.dataQuality.searchRadiusKm}km.` : ""}${hasComparables ? " Our estimate is built from these listings' nightly rates and occupancy." : ""}`}
            />

            {r.dataQuality?.disclaimer && (
              <div className={`mb-4 rounded-lg border p-3 text-sm ${
                r.dataQuality.level === "low"
                  ? "border-warning/50 bg-warning/10 text-warning-foreground"
                  : "border-primary/30 bg-primary/5 text-foreground"
              }`}>
                <p className="font-medium mb-1">
                  {r.dataQuality.level === "low" ? "Limited Data Available" : "Data Note"}
                </p>
                {/* Batch 21 (C1): on a funnel or a prospect's report the provider's "Book a web meeting with Stayful" sentence is dropped. */}
                <p className="text-xs">{funnel ? stripStayfulPitch(r.dataQuality.disclaimer) : r.dataQuality.disclaimer}</p>
                {r.dataQuality.level === "low" && !funnel && (
                  <a href="https://calendly.com/zac-stayful/call" target="_blank" rel="noopener noreferrer"
                    className="mt-2 inline-block text-xs font-medium text-primary underline">
                    Book your profitability action plan
                  </a>
                )}
              </div>
            )}

            {!r.dataQuality?.disclaimer && (
              <p className="mb-4 text-xs text-muted-foreground">
                Note: {r.dataQuality?.comparablesFound ?? (hasComparables ? r.shortLet.comparables.length : 8)} comparable properties found in this market. Analysis is based on available data.
              </p>
            )}

            {/* ─ Financial summary row ─ */}
            <div className="mb-4 grid grid-cols-3 gap-3">
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-[11px] text-muted-foreground">Avg. Nightly Rate</p>
                <p className="mt-1 text-xl font-bold text-foreground">{gbp(poolAvgAdr)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-[11px] text-muted-foreground">Avg. Occupancy</p>
                <p className="mt-1 text-xl font-bold text-foreground">{pct(poolAvgOccupancy)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-[11px] text-muted-foreground">Avg. Annual Revenue</p>
                <p className="mt-1 text-xl font-bold text-foreground">{gbp(poolAvgRevenue)}</p>
              </div>
            </div>

            {/* ─ Comp Set Benchmarks banner ─ */}
            {hasComparables && (
              <div className="mb-6 rounded-lg border border-border bg-card p-4">
                <div className="mb-3">
                  <p className="text-sm font-semibold text-foreground">Comp Set Benchmarks</p>
                  <p className="text-xs text-muted-foreground">What your listing needs to match the market</p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-muted/50 p-3">
                    <p className="text-[11px] text-muted-foreground">Avg. Rating</p>
                    <p className="mt-1 text-xl font-bold text-foreground flex items-center gap-1">
                      {avgRating > 0 ? (
                        <><Star className="h-4 w-4 text-warning fill-warning" />{roundReviewRating(avgRating)}</>
                      ) : (
                        <span className="text-base font-semibold text-muted-foreground/50">N/A</span>
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg bg-muted/50 p-3">
                    <p className="text-[11px] text-muted-foreground">Avg. Reviews</p>
                    <p className="mt-1 text-xl font-bold text-foreground">
                      {avgReviews > 0 ? avgReviews : <span className="text-base font-semibold text-muted-foreground/50">N/A</span>}
                    </p>
                  </div>
                  <div className="rounded-lg bg-muted/50 p-3">
                    <p className="text-[11px] text-muted-foreground">Avg. Listing Age</p>
                    <p className="mt-1 text-xl font-bold text-foreground">
                      {avgListingAge > 0 ? `${avgListingAge} yrs` : <span className="text-base font-semibold text-muted-foreground/50">N/A</span>}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* ─ Methodology snapshot + source attribution ─ */}
            {r.shortLet.comparables.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {listingsNearby ? (
                    <>Based on {comparablesSourceLine({ comparables: r.dataQuality?.comparablesFound ?? r.shortLet.comparables.length, radiusKm: r.dataQuality?.searchRadiusKm ?? 0, nearby: listingsNearby })}</>
                  ) : (
                    <>
                      Based on{" "}
                      <span className="font-semibold text-foreground">{r.dataQuality?.comparablesFound ?? r.shortLet.comparables.length}</span>
                      {r.shortLet.activeListings > (r.dataQuality?.comparablesFound ?? r.shortLet.comparables.length) && (
                        <> of <span className="font-semibold text-foreground">{r.shortLet.activeListings}</span></>
                      )}
                      {" "}active Airbnb listings
                      {r.dataQuality?.searchRadiusKm ? <> within <span className="font-semibold text-foreground">{r.dataQuality.searchRadiusKm} km</span></> : null}
                    </>
                  )}
                  {" "}· Median-aggregated · Updated {formatRelativeTime(r.updatedAt)}
                  {r.dataQuality?.searchBroadened && (
                    <span className="text-muted-foreground/80"> (search radius broadened)</span>
                  )}
                </p>
                <span className="inline-flex items-center gap-1 rounded-full bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground whitespace-nowrap">
                  <Home className="h-3 w-3" aria-hidden="true" />
                  Sourced from Airbnb · via Airbtics
                </span>
              </div>
            )}

            {/* ─ Filter banner (always visible when comps exist) ─ */}
            {r.shortLet.comparables.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3">
                <div className="flex items-center gap-2 text-sm">
                  <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  {hasFilters ? (
                    <span className="text-foreground">
                      Showing <span className="font-semibold">{includedComps.length} of {allComps.length}</span> comparables ·
                      {" "}Filtered Estimate: <span className="font-semibold">{gbp(filteredEstimate)}/yr</span>
                    </span>
                  ) : (
                    <span className="text-foreground">
                      Refine your estimate: exclude any comparable that doesn&apos;t match your property (wrong size, luxury outlier, sparse listing) to see a tailored figure.
                    </span>
                  )}
                </div>
                {hasFilters && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setExcludedComps(new Set())}
                    className="shrink-0"
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Reset filters
                  </Button>
                )}
              </div>
            )}

            {/* ─ PMI-style comp cards + Decision Engine ─ */}
            {r.shortLet.comparables.length > 0 ? (
              <>
                <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {[...r.shortLet.comparables.entries()]
                    .sort(([a], [b]) => {
                      const aEx = excludedComps.has(a);
                      const bEx = excludedComps.has(b);
                      return aEx === bEx ? 0 : aEx ? 1 : -1;
                    })
                    .map(([i, comp]) => {
                    const isExcluded = excludedComps.has(i);
                    const isTopPerformer = !isExcluded && topCut !== null && comp.annualRevenue >= topCut;
                    const ratingDisplay = comp.rating > 0 ? roundReviewRating(comp.rating) : null;
                    const ratingAboveAvg = !isExcluded && avgRating > 0 && comp.rating > 0 && comp.rating > avgRating + 0.05;
                    const ratingBelowAvg = !isExcluded && avgRating > 0 && comp.rating > 0 && comp.rating < avgRating - 0.05;
                    return (
                      <Card
                        key={i}
                        className={`relative overflow-hidden transition-all ${isTopPerformer ? "ring-1 ring-success" : ""} ${isExcluded ? "opacity-50 grayscale" : ""}`}
                      >
                        {isTopPerformer && (
                          <div className="absolute left-0 right-0 top-0 h-0.5 bg-success" />
                        )}
                        {comp.thumbnailUrl && (
                          <div className="aspect-[16/9] w-full overflow-hidden">
                            <img
                              src={comp.thumbnailUrl}
                              alt={comp.title || `Listing ${i + 1}`}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          </div>
                        )}
                        <CardContent className={comp.thumbnailUrl ? "p-4 pt-3" : "p-4"}>
                          {/* Header */}
                          <div className="mb-3 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className={`truncate text-sm font-semibold leading-tight text-foreground ${isExcluded ? "line-through" : ""}`}>
                                {comp.title || `Listing ${i + 1}`}
                              </p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {comp.bedrooms}b · {comp.accommodates}g{comp.distance != null ? ` · ${comp.distance} km` : ""}
                              </p>
                            </div>
                            {isExcluded ? (
                              <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground whitespace-nowrap">
                                Excluded
                              </span>
                            ) : isTopPerformer ? (
                              <span title="In the top 25% of these comparables by revenue" className="inline-flex shrink-0 items-center rounded-full bg-success/15 px-1.5 py-0.5 text-[10px] font-semibold text-success whitespace-nowrap">
                                Top
                              </span>
                            ) : null}
                          </div>

                          {/* Primary metrics */}
                          <div className="mb-3 grid grid-cols-3 divide-x divide-border/50 rounded-lg bg-muted/40 px-2 py-2.5">
                            <div className="px-1 text-center">
                              <p className="text-[10px] text-muted-foreground">Nightly</p>
                              <p className="mt-0.5 text-sm font-bold text-foreground">{gbp(comp.averageDailyRate)}</p>
                            </div>
                            <div className="px-1 text-center">
                              <p className="text-[10px] text-muted-foreground">Occupancy</p>
                              <p className="mt-0.5 text-sm font-bold text-foreground">{pct(comp.occupancyRate)}</p>
                            </div>
                            <div className="px-1 text-center">
                              <p className="text-[10px] text-muted-foreground">Annual</p>
                              <p className="mt-0.5 text-sm font-bold text-foreground">{gbp(comp.annualRevenue)}</p>
                            </div>
                          </div>

                          {/* Secondary: rating + review count */}
                          <div className="mb-2 flex items-center gap-1.5 flex-wrap">
                            {ratingDisplay ? (
                              <>
                                <Star className="h-3.5 w-3.5 fill-warning text-warning" />
                                <span className="text-sm font-medium">{ratingDisplay}</span>
                                {comp.reviewCount > 0 && (
                                  <>
                                    <span className="text-[11px] text-muted-foreground">·</span>
                                    <span className="text-xs text-muted-foreground">{comp.reviewCount} review{comp.reviewCount === 1 ? "" : "s"}</span>
                                  </>
                                )}
                                {ratingAboveAvg && (
                                  <span className="rounded-full bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">↑ above avg</span>
                                )}
                                {ratingBelowAvg && (
                                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">↓ below avg</span>
                                )}
                              </>
                            ) : (
                              <span className="text-xs text-muted-foreground">No rating yet</span>
                            )}
                          </div>

                          {/* Listing activity: days available + listing age */}
                          {(() => {
                            const daysEff = comp.daysAvailable > 0
                              ? comp.daysAvailable
                              : Math.round(comp.occupancyRate * 365);
                            const hasAge = comp.listingAge > 0;
                            if (daysEff <= 0 && !hasAge) return null;
                            return (
                              <div className="mb-3 flex items-center gap-2 text-[11px] text-muted-foreground">
                                {daysEff > 0 && (
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="h-3 w-3" aria-hidden="true" />
                                    {daysEff} days/yr
                                  </span>
                                )}
                                {daysEff > 0 && hasAge && <span className="text-muted-foreground/60">·</span>}
                                {hasAge && (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3" aria-hidden="true" />
                                    {comp.listingAge} yr{comp.listingAge === 1 ? "" : "s"} old
                                  </span>
                                )}
                              </div>
                            );
                          })()}

                          {/* Airbnb-branded action button */}
                          {comp.url ? (
                            comp.url.startsWith("https://www.airbnb.") ? (
                              <a
                                href={comp.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#FF385C]/10 px-3 py-1.5 text-xs font-semibold text-[#FF385C] transition-colors hover:bg-[#FF385C]/20"
                              >
                                View on Airbnb
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            ) : (
                              <a
                                href={comp.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
                              >
                                View listing
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )
                          ) : (
                            <div className="flex w-full items-center justify-center rounded-md bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                              Listing URL unavailable
                            </div>
                          )}

                          {/* Exclude / Include toggle */}
                          <button
                            type="button"
                            onClick={() => {
                              setExcludedComps((prev) => {
                                const next = new Set(prev);
                                if (next.has(i)) next.delete(i);
                                else next.add(i);
                                return next;
                              });
                            }}
                            className={
                              isExcluded
                                ? "mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                                : "mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                            }
                            aria-pressed={isExcluded}
                            aria-label={isExcluded ? "Include this comp in your estimate" : "Exclude this comp from your estimate"}
                          >
                            {isExcluded ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Include
                              </>
                            ) : (
                              <>
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                Exclude from estimate
                              </>
                            )}
                          </button>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                {/* ─ Decision Engine ─ */}
                <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* To Match the Market */}
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                    <div className="mb-3">
                      <p className="text-sm font-semibold text-foreground">To Match the Market</p>
                      <p className="text-xs text-muted-foreground">
                        Benchmark from all {comps.length} comparable propert{comps.length === 1 ? "y" : "ies"}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Target Nightly Rate</span>
                        <span className="text-sm font-bold text-foreground">{gbp(poolAvgAdr)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Target Occupancy</span>
                        <span className="text-sm font-bold text-foreground">{pct(poolAvgOccupancy)}</span>
                      </div>
                      {avgRating > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-muted-foreground">Target Rating</span>
                          <span className="flex items-center gap-1 text-sm font-bold text-foreground">
                            <Star className="h-3.5 w-3.5 fill-warning text-warning" />
                            {roundReviewRating(avgRating)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between border-t border-primary/20 pt-2">
                        <span className="text-xs font-medium text-muted-foreground">Target Annual Revenue</span>
                        <span className="text-base font-bold text-foreground">{gbp(poolAvgRevenue)}</span>
                      </div>
                    </div>
                  </div>

                  {/* To Beat the Market */}
                  <div className="rounded-xl border border-success/30 bg-success/5 p-4">
                    <div className="mb-3">
                      <p className="text-sm font-semibold text-foreground">To Beat the Market</p>
                      <p className="text-xs text-muted-foreground">
                        Where the top 25% of the {comps.length} comparable{comps.length === 1 ? "" : "s"}{excludedComps.size > 0 ? " you kept" : ""} start
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Target Nightly Rate</span>
                        <span className="text-sm font-bold text-success">{gbp(beatAvgAdr)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Target Occupancy</span>
                        <span className="text-sm font-bold text-success">{pct(beatAvgOccupancy)}</span>
                      </div>
                      <div className="flex items-center justify-between border-t border-success/20 pt-2">
                        <span className="text-xs font-medium text-muted-foreground">Target Annual Revenue</span>
                        <span className="text-base font-bold text-success">{gbp(beatAvgRevenue)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <Card className="border-l-4 border-l-primary">
                <CardContent className="py-6">
                  <div className="flex items-start gap-3">
                    <BarChart3 className="h-5 w-5 shrink-0 text-primary mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        Market Data Summary
                      </p>
                      <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">
                        {r.shortLet.annualRevenue > 0 ? (
                          <>Analysis based on comparable {r.property.bedrooms}-bedroom properties near <span className="font-medium text-foreground">{r.property.postcode}</span>. Data represents performance from the local short-term rental market.</>
                        ) : (
                          <>Limited short-term rental data available near <span className="font-medium text-foreground">{r.property.postcode}</span>. This may be a rural or unique area with low competition, which can be advantageous for short-term letting.</>
                        )}
                      </p>
                      {/* On a funnel this is the customer's prospect. Inviting
                          them to book a call with us, from a page carrying the
                          customer's logo, is exactly the confusion the
                          white-label feature exists to prevent. */}
                      {funnel ? (
                        funnel.brand.replyToEmail ? (
                          <p className="mt-3 text-xs text-muted-foreground leading-relaxed">
                            For individual comparable listings, get in touch with {funnelLabel(funnel)} at{" "}
                            <a href={`mailto:${funnel.brand.replyToEmail}`} className="font-semibold text-primary hover:underline">
                              {funnel.brand.replyToEmail}
                            </a>
                            .
                          </p>
                        ) : null
                      ) : (
                        <>
                          <p className="mt-3 text-xs text-muted-foreground leading-relaxed">
                            For individual comparable listings with direct Airbnb links, contact Stayful for a comprehensive property assessment.
                          </p>
                          <a
                            href="https://calendly.com/stayful"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                          >
                            <Phone className="h-3 w-3" />
                            Book your profitability action plan
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {r.competitors && (
              <CompetitorsPanel competitors={r.competitors} centre={r.coordinates} bedrooms={r.property.bedrooms} />
            )}

            {/* Data Note */}
            <div className="mt-4 rounded-lg border border-border bg-muted/30 p-4">
              <div className="flex items-start gap-2">
                <Info className="h-4 w-4 shrink-0 text-muted-foreground mt-0.5" />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <span className="font-semibold">Data Note:</span> Revenue estimates are based on current market data and comparable property performance. Actual results may vary depending on property quality, pricing strategy, and market conditions.
                </p>
              </div>
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 3: Advised Amenities
              ══════════════════════════════════════════════════════════ */}
          <section id="amenities" ref={setSectionRef("amenities")} className="mb-12">
            <SectionHeading
              icon={Sparkles}
              title="Advised Amenities"
              subtitle="Based on the top 5 performing properties in your area, these amenities are recommended."
            />

            {/* Essential Amenities */}
            <div className="mb-6">
              <div className="mb-3 flex items-center gap-2">
                <h3 className="text-sm font-bold text-foreground">Essential Amenities</h3>
                <Badge className="bg-success text-success-foreground">Must Have</Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { icon: Wifi, label: "WiFi", note: "5/5 top properties" },
                  { icon: Flame, label: "Kitchen", note: "5/5 top properties" },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg border border-border border-l-4 border-l-success bg-card px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="h-4 w-4 text-success" />
                      <span className="text-sm font-medium text-foreground">
                        {item.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{item.note}</span>
                      <Info className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recommended Amenities */}
            <div className="mb-6">
              <div className="mb-3 flex items-center gap-2">
                <h3 className="text-sm font-bold text-foreground">Recommended Amenities</h3>
                <Badge className="bg-primary/10 text-primary">Competitive Edge</Badge>
              </div>
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
                {[
                  { label: "Garden", score: "3/5" },
                  { label: "Workspace", score: "2/5" },
                  { label: "Free Parking", score: "1/5" },
                  { label: "Smart TV", score: "1/5" },
                  { label: "Coffee Machine", score: "1/5" },
                  { label: "High-Speed Internet", score: "1/5" },
                  { label: "Printer", score: "1/5" },
                  { label: "Meeting Space", score: "1/5" },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-medium text-foreground">{item.label}</p>
                      <p className="text-[11px] text-muted-foreground">{item.score}</p>
                    </div>
                    <Info className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </div>
                ))}
              </div>
            </div>

            {/* Unique Differentiators */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Zap className="h-4 w-4 text-warning" />
                  Unique Differentiators
                </CardTitle>
                <CardDescription>
                  Properties with these amenities command rate premiums of 15-30%
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {[
                    "Hot Tub",
                    "EV Charger",
                    "Pet Friendly",
                    "Pool",
                    "Smart Lock",
                    "High-Speed Internet",
                  ].map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center rounded-full bg-warning/10 px-4 py-2 text-sm font-semibold text-warning ring-1 ring-warning/20"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </CardContent>
            </Card>
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 4: Revenue (Short-Term vs Long-Term Breakdown)
              ══════════════════════════════════════════════════════════ */}
          <section id="revenue" ref={setSectionRef("revenue")} className="mb-12">
            <SectionHeading
              icon={DollarSign}
              title="Revenue Breakdown"
              subtitle="Detailed cost analysis: Short-Term vs Long-Term letting"
            />


            <div className="grid gap-6 lg:grid-cols-2">
              {/* Short-Term Rental Estimate */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <TrendingUp className="h-4 w-4 text-success" />
                    Short-Term Rental Estimate
                  </CardTitle>
                  <CardDescription>Annual projection based on comparable Airbnb properties</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
                      <span className="text-sm font-medium">Gross Revenue</span>
                      <div className="text-right">
                        <span className="text-sm font-bold text-foreground">{gbp(grossAnnual)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">({gbp(Math.round(grossAnnual / 12))}/mo)</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-2.5">
                      <span className="text-sm text-muted-foreground">Platform Fees ({effPlatformPct}%)</span>
                      <div className="text-right">
                        <span className="text-sm font-medium text-destructive">-{gbp(platformFees)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">(-{gbp(Math.round(platformFees / 12))}/mo)</span>
                      </div>
                    </div>
                    {selfManaged ? (
                      <div className="flex items-center justify-between rounded-lg bg-success/5 px-4 py-2.5">
                        <span className="text-sm text-muted-foreground">Management Fees (self-managed)</span>
                        <span className="text-sm font-medium text-success">Excluded</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-2.5">
                        <span className="text-sm text-muted-foreground">Management Fees ({effMgmtPct}%)</span>
                        <div className="text-right">
                          <span className="text-sm font-medium text-destructive">-{gbp(managementFees)}</span>
                          <span className="ml-1 text-xs text-muted-foreground">(-{gbp(Math.round(managementFees / 12))}/mo)</span>
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-2.5">
                      <span className="text-sm text-muted-foreground">Cleaning &amp; Laundry ({cleaningPctLabel}%)</span>
                      <div className="text-right">
                        <span className="text-sm font-medium text-destructive">-{gbp(cleaningLaundry)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">(-{gbp(Math.round(cleaningLaundry / 12))}/mo)</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-destructive/5 px-4 py-3">
                      <span className="text-sm font-medium">Total Operating Costs ({totalOpsPctLabel}%)</span>
                      <div className="text-right">
                        <span className="text-sm font-bold text-destructive">-{gbp(totalOperatingCosts)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">(-{gbp(Math.round(totalOperatingCosts / 12))}/mo)</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-success/10 px-4 py-3">
                      <span className="text-sm font-bold text-foreground">Net Annual Revenue</span>
                      <div className="text-right">
                        <span className="text-lg font-bold text-success">{gbp(stlNetAnnual)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">({gbp(Math.round(stlNetAnnual / 12))}/mo)</span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Long-Term Let Comparison */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <TrendingDown className="h-4 w-4 text-muted-foreground" />
                    Long-Term Let Comparison
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
                      <span className="text-sm font-medium">Gross Rental Income</span>
                      <div className="text-right">
                        <span className="text-sm font-bold text-foreground">{gbp(ltlGrossAnnual)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">({gbp(Math.round(ltlGrossAnnual / 12))}/mo)</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-2.5">
                      <span className="text-sm text-muted-foreground">Letting Agent Fees (10%)</span>
                      <div className="text-right">
                        <span className="text-sm font-medium text-destructive">-{gbp(ltlAgentFees)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">(-{gbp(Math.round(ltlAgentFees / 12))}/mo)</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
                      <span className="text-sm font-bold text-foreground">Net Annual Revenue</span>
                      <div className="text-right">
                        <span className="text-lg font-bold text-foreground">{gbp(ltlNetAnnual)}</span>
                        <span className="ml-1 text-xs text-muted-foreground">({gbp(Math.round(ltlNetAnnual / 12))}/mo)</span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Difference Card */}
            <Card className={`mt-6 border-l-4 ${revDifference >= 0 ? "border-l-success" : "border-l-destructive"}`}>
              <CardContent className="flex flex-col items-center gap-2 py-6 text-center sm:flex-row sm:justify-center sm:gap-8 sm:text-left">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Short-Term vs Long-Term Difference
                  </p>
                  <p className={`text-3xl font-bold ${revDifference >= 0 ? "text-success" : "text-destructive"}`}>
                    {revDifference >= 0 ? "+" : ""}{gbp(revDifference)}
                    <span className="text-base font-normal text-muted-foreground">/year ({revDifference >= 0 ? "+" : ""}{gbp(revDifferenceMonthly)}/mo)</span>
                  </p>
                </div>
                <div className="hidden h-12 w-px bg-border sm:block" />
                <div>
                  <p className={`text-xl font-bold ${revDifference >= 0 ? "text-success" : "text-destructive"}`}>
                    {revDifference >= 0 ? "+" : ""}{gbp(revDifferenceMonthly)}
                    <span className="text-sm font-normal text-muted-foreground">/month</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    ({revDifferencePct >= 0 ? "+" : ""}{revDifferencePct}% vs long-term let)
                  </p>
                </div>
              </CardContent>
            </Card>
            {/* Batch 28, Part H: the same home as a buy-to-let, on this report's own long-let valuation (no extra charge). */}
            <BuyToLetInstead result={r} />
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 5: 12-Month Forecast
              ══════════════════════════════════════════════════════════ */}
          <section id="forecast" ref={setSectionRef("forecast")} className="mb-12">
            <SectionHeading
              icon={LineChart}
              title="12-Month Forecast"
              subtitle="Monthly revenue projections with seasonal adjustments"
            />

            {/* Stats row */}
            <div className="mb-6 grid gap-4 grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="pt-4 text-center">
                  <p className="text-xs text-muted-foreground">Peak Months</p>
                  <p className="mt-1 text-2xl font-bold text-success">{peakMonthCount}</p>
                  <p className="text-[10px] text-muted-foreground">STL beats LTL</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-center">
                  <p className="text-xs text-muted-foreground">Below Long-Let</p>
                  <p className="mt-1 text-2xl font-bold text-destructive">{belowLtlCount}</p>
                  <p className="text-[10px] text-muted-foreground">months</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-center">
                  <p className="text-xs text-muted-foreground">Best Month</p>
                  <p className="mt-1 text-lg font-bold text-success">{MONTH_NAMES[bestMonthIdx]}</p>
                  <p className="text-xs font-semibold text-success">{gbp(stlMonthlyNet[bestMonthIdx])}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-center">
                  <p className="text-xs text-muted-foreground">Worst Month</p>
                  <p className="mt-1 text-lg font-bold text-destructive">{MONTH_NAMES[worstMonthIdx]}</p>
                  <p className="text-xs font-semibold text-destructive">{gbp(stlMonthlyNet[worstMonthIdx])}</p>
                </CardContent>
              </Card>
            </div>

            {/* Chart */}
            <Card className="mb-6">
              <CardContent className="pt-4">
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData}>
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 12, fill: "#6e9164" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "#6e9164" }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `£${(v / 1000).toFixed(0)}k`}
                        width={50}
                      />
                      <Tooltip
                        formatter={(value, name) =>
                          Array.isArray(value)
                            ? [`${gbp(Number(value[0] ?? 0))} – ${gbp(Number(value[1] ?? 0))}`, String(name)]
                            : [gbp(Number(value ?? 0)), ""]
                        }
                        contentStyle={{
                          backgroundColor: "#e6ebd7",
                          border: "1px solid #aab99b",
                          borderRadius: "8px",
                          fontSize: "12px",
                        }}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }}
                      />
                      <ReferenceLine y={0} stroke="#aab99b" />
                      {band && (
                        <Area
                          type="monotone"
                          dataKey="band"
                          name="Similar listings (middle half)"
                          stroke="none"
                          fill="#5d8156"
                          fillOpacity={0.12}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="Short Let"
                        stroke="#5d8156"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: "#5d8156", stroke: "#5d8156" }}
                        activeDot={{ r: 6 }}
                      />
                      <Line
                        type="linear"
                        dataKey="Long Let"
                        stroke="#c3cdaf"
                        strokeWidth={2}
                        strokeDasharray="6 4"
                        dot={{ r: 3, fill: "#c3cdaf", stroke: "#c3cdaf" }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                {(band || stayLine) && (
                  <div className="mt-2 space-y-1 text-[11px] leading-relaxed text-muted-foreground">
                    {band && <p>Shaded: the middle half of similar listings each month (gross revenue).</p>}
                    {stayLine && <p>{stayLine}</p>}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Monthly breakdown table */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Monthly Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th className="pb-2 font-medium">Month</th>
                        <th className="pb-2 font-medium">Short-Term Net</th>
                        <th className="pb-2 font-medium">Long-Term Net</th>
                        <th className="pb-2 font-medium">Difference</th>
                        <th className="pb-2 font-medium">Occupancy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {MONTHS.map((month, i) => {
                        const stlNet = stlMonthlyNet[i];
                        const diff = stlNet - ltlMonthlyNet;
                        const badge = getMonthBadge(i);
                        return (
                          <tr
                            key={month}
                            className={`border-b border-border/50 last:border-0 ${badge?.label === "Peak" ? "bg-success/5" : badge?.label === "Below Average" ? "bg-destructive/5" : ""}`}
                          >
                            <td className="py-2 pr-4 font-medium">
                              <span className="flex items-center gap-2">
                                {MONTH_NAMES[i]}
                                {badge && (
                                  <Badge className={badge.className}>{badge.label}</Badge>
                                )}
                              </span>
                            </td>
                            <td className="py-2 pr-4 font-semibold">{gbp(stlNet)}</td>
                            <td className="py-2 pr-4">{gbp(ltlMonthlyNet)}</td>
                            <td className={`py-2 pr-4 font-semibold ${diff >= 0 ? "text-success" : "text-destructive"}`}>
                              {diff >= 0 ? "+" : ""}{gbp(diff)}
                            </td>
                            <td className="py-2">{Math.round(monthlyOccupancy[i] * 100)}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 7: Local Area Intelligence
              ══════════════════════════════════════════════════════════ */}
          <section id="local-area" ref={setSectionRef("local-area")} className="mb-12">
            <SectionHeading
              icon={MapPin}
              title="Local Area Intelligence"
              subtitle="Demand drivers and attractions near that will generate bookings"
            />

            {/* Narrative */}
            <Card className="mb-6">
              <CardContent className="py-6">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                    <Building2 className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground mb-1">
                      Why People Would Book Your Property
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {narrative}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Demand Drivers 2x2 Grid */}
            <div className="grid gap-4 sm:grid-cols-2">
              {demandCategories.map((cat) => {
                const nearest = cat.items.length > 0 ? cat.items[0] : null;
                const impact = cat.items.length >= 3 ? "high impact" : cat.items.length >= 1 ? "medium impact" : "low impact";
                const impactColor = cat.items.length >= 3 ? "bg-success/10 text-success" : cat.items.length >= 1 ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground";

                return (
                  <Card key={cat.key}>
                    <CardContent className="pt-4">
                      <div className="flex items-start gap-3">
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${cat.iconBg}`}>
                          <cat.icon className={`h-5 w-5 ${cat.iconColor}`} />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold text-foreground">
                              {cat.label}
                            </p>
                            <Badge className={impactColor}>{impact}</Badge>
                          </div>
                          {nearest && (
                            <>
                              <p className="mt-1 text-sm text-foreground">{nearest.name}</p>
                              <p className="text-xs text-muted-foreground">{nearest.distance} km away</p>
                            </>
                          )}
                          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                            {cat.items.length > 0
                              ? `${cat.items.length} ${cat.label.toLowerCase()} found nearby, providing consistent booking demand.`
                              : `No ${cat.label.toLowerCase()} found nearby.`
                            }
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 7b: Due diligence (PropertyData registers)
              ══════════════════════════════════════════════════════════ */}
          {(r.dueDiligence || r.epc || r.councilTax || r.growth) && (
            <section id="due-diligence" ref={setSectionRef("due-diligence")} className="mb-12">
              <SectionHeading
                icon={ShieldCheck}
                title="Before You Commit"
                subtitle="What the public registers say about this property, what it costs to hold, and how easily it would sell or let on."
              />
              <DueDiligencePanel result={r} />
            </section>
          )}

          {/* ══════════════════════════════════════════════════════════
              Section 8: Long-Term Direct Booking Potential
              ══════════════════════════════════════════════════════════ */}
          <section id="bookings" ref={setSectionRef("bookings")} className="mb-12">
            <SectionHeading
              icon={Target}
              title="Long-Term Direct Booking Potential"
              subtitle="Assessment of your property's ability to attract direct bookings from hospitals, universities, contractors and events."
            />

            {/* Score + Contributing Factors side by side */}
            <div className="grid gap-6 lg:grid-cols-2 mb-6">
              {/* Left: Circular score */}
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-8">
                  <div className="relative">
                    <CircularScore
                      score={bookingScore}
                      max={100}
                      size={160}
                      strokeWidth={12}
                      color={bookingScoreColor}
                    />
                  </div>
                  <p className={`mt-3 text-lg font-bold ${bookingScore >= 60 ? "text-success" : bookingScore >= 40 ? "text-warning" : "text-destructive"}`}>
                    {bookingRating}
                  </p>
                  <p className="text-xs text-muted-foreground">Direct Booking Potential</p>
                </CardContent>
              </Card>

              {/* Right: Contributing Factors */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Contributing Factors</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    {bookingFactors.map((factor) => (
                      <div key={factor.label} className="flex items-center gap-3">
                        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${factor.iconBg}`}>
                          <factor.icon className={`h-4 w-4 ${factor.iconColor}`} />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium">{factor.label}</span>
                            <Badge className={
                              factor.scoreLbl === "High" ? "bg-success text-success-foreground" :
                              factor.scoreLbl === "Medium" ? "bg-warning text-warning-foreground" :
                              "bg-muted text-muted-foreground"
                            }>{factor.scoreLbl}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">{factor.detail}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Direct Booking Tip */}
            <Card className="border-l-4 border-l-primary">
              <CardContent className="py-4">
                <p className="text-sm text-muted-foreground leading-relaxed">
                  <span className="font-bold text-foreground">Direct Booking Tip: </span>
                  Building direct booking relationships takes time.{" "}
                  {funnel
                    ? "Converting platform guests into repeat direct customers reduces platform fees from 15% to near-zero on those bookings."
                    : "Stayful focuses on converting platform guests into repeat direct customers, reducing platform fees from 15% to near-zero on direct bookings."}{" "}
                  By year 3, properties typically achieve 30-50% direct bookings, significantly boosting profitability.
                </p>
              </CardContent>
            </Card>
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 9: Risk Profile Assessment
              ══════════════════════════════════════════════════════════ */}
          <section id="risk" ref={setSectionRef("risk")} className="mb-12">
            <SectionHeading
              icon={AlertTriangle}
              title="Risk Profile Assessment"
              subtitle="Investment risk score based on revenue consistency and long-term comparison (0 = Low Risk, 100 = High Risk)"
            />

            {/* Score + Risk label side by side */}
            <div className="grid gap-6 lg:grid-cols-2 mb-6">
              {/* Left: Circular gauge */}
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-8">
                  <div className="relative">
                    <CircularScore
                      score={overallRiskScore}
                      max={100}
                      size={160}
                      strokeWidth={12}
                      color={v.riskLevel === "low" ? "#64a064" : v.riskLevel === "moderate" ? "#c8b464" : "#b45050"}
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Right: Risk label card */}
              <Card>
                <CardContent className="flex flex-col justify-center py-8">
                  <div className="flex items-center gap-3 mb-3">
                    {v.riskLevel === "low" ? (
                      <CheckCircle2 className="h-6 w-6 text-success" />
                    ) : v.riskLevel === "moderate" ? (
                      <AlertTriangle className="h-6 w-6 text-warning" />
                    ) : (
                      <XCircle className="h-6 w-6 text-destructive" />
                    )}
                    <h3 className="text-xl font-bold text-foreground">{riskLabel}</h3>
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {v.riskLevel === "low"
                      ? "This property shows strong fundamentals with consistent revenue potential and manageable risk factors."
                      : v.riskLevel === "moderate"
                        ? "This property shows moderate risk factors. Revenue is achievable but may be subject to seasonal variation."
                        : "This property carries higher risk factors that should be carefully considered before proceeding."}
                  </p>

                  {revDifference < 0 && (
                    <div className="mt-4 rounded-lg bg-destructive/10 px-4 py-3">
                      <p className="text-sm text-destructive">
                        Short-term letting produces {gbp(Math.abs(revDifference))} less annually than long-term letting after operating costs.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Risk Factor Breakdown */}
            <div className="mb-4 flex items-center gap-2">
              <h3 className="text-sm font-bold text-foreground">Risk Factor Breakdown</h3>
              <Info className="h-4 w-4 text-muted-foreground" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 mb-6">
              {riskFactors.map((rf) => (
                <Card key={rf.name}>
                  <CardContent className="pt-4 pb-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-semibold text-foreground">{rf.name}</span>
                      <span className="text-sm font-bold text-foreground">{rf.score}/100</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted mb-2">
                      <div
                        className={`h-full rounded-full transition-all ${rf.score <= 30 ? "bg-success" : rf.score <= 60 ? "bg-warning" : "bg-destructive"}`}
                        style={{ width: `${rf.score}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{rf.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Disclaimer */}
            <Card className="border-l-4 border-l-warning bg-warning/5">
              <CardContent className="py-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-warning mt-0.5" />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Risk scores are estimates based on available market data and location analysis. Individual circumstances may vary.{" "}
                    {funnel
                      ? `We recommend discussing your specific situation with ${funnelLabel(funnel)}.`
                      : "We recommend discussing your specific situation with a Stayful advisor."}
                  </p>
                </div>
              </CardContent>
            </Card>
          </section>

          {/* ══════════════════════════════════════════════════════════
              Section 10: Data Sources & Methodology
              ══════════════════════════════════════════════════════════ */}
          {/* ══════════════════════════════════════════════════════════
              FAQ Section (replaced Data Sources)
              ══════════════════════════════════════════════════════════ */}
          {/* Members-only. This whole section sells Stayful's management
              service — "With Stayful managing…", "Stayful holds a security
              deposit", a 30-day notice period. On a white-label funnel it
              would be marketing us to the customer's own prospect, which is
              worse than any branding leak. */}
          {!funnel && (
          <section id="faq" ref={setSectionRef("faq")} className="mb-12">
            <SectionHeading
              icon={HelpCircle}
              title="Frequently Asked Questions"
              subtitle="Everything you need to know about short-term letting with Stayful"
            />

            <div className="space-y-3">
              {[
                {
                  emoji: "💷",
                  question: "Will I actually earn these numbers?",
                  short: "Based on real active Airbnb listings in your postcode, median-aggregated — not national averages.",
                  answer: (
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      These projections are built from active Airbnb listings within the search radius of the property. The methodology uses the median revenue across comparable listings — not the top performers — so the figure shown represents what a typical, well-managed property in this area earns. The user can refine the figure on the Comparables tab by excluding listings that don&apos;t match their property, and the estimate updates in real time.
                    </p>
                  ),
                },
                {
                  emoji: "⏱",
                  question: "What does this actually involve day to day?",
                  short: "With Stayful managing, your involvement is zero. Here is what that means in practice.",
                  answer: (
                    <div>
                      <div className="grid gap-2 sm:grid-cols-2 mb-4">
                        {["Guest enquiries and messaging", "Check-in and check-out coordination", "Dynamic pricing and calendar management", "Cleaning and laundry between stays", "Maintenance issues and repairs", "Review management and guest feedback", "Listing optimisation and photography", "Monthly income statements"].map((task) => (
                          <div key={task} className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                              <span className="text-xs text-foreground">{task}</span>
                            </div>
                            <span className="text-[10px] font-semibold text-success bg-success/10 px-1.5 py-0.5 rounded">Stayful</span>
                          </div>
                        ))}
                      </div>
                      <p className="text-sm leading-relaxed text-muted-foreground">
                        Your role as the property owner is to be available for significant maintenance decisions and to receive your monthly income. You can review everything through your owner dashboard at any time.
                      </p>
                    </div>
                  ),
                },
                {
                  emoji: "💼",
                  question: "What does management cost and what do I get for it?",
                  short: "15% of revenue. Only charged on booked nights. No hidden fees.",
                  answer: (
                    <div>
                      <div className="mb-4 flex items-baseline gap-3">
                        <span className="text-3xl font-bold text-foreground">15%</span>
                        <span className="text-sm text-muted-foreground">of revenue · only charged on nights that are booked</span>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 mb-4">
                        {["Professional listing setup and photography", "Dynamic pricing updated daily", "24/7 guest communication", "Cleaning and linen coordination", "Maintenance network and coordination", "Multi-platform distribution (Airbnb, Booking.com, direct)", "Monthly owner statements", "Dedicated property manager"].map((item) => (
                          <div key={item} className="flex items-center gap-2 text-xs text-muted-foreground">
                            <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                            {item}
                          </div>
                        ))}
                      </div>
                      <div className="rounded-lg border border-success/30 bg-success/5 px-4 py-3">
                        <p className="text-xs font-semibold text-foreground">No lock-in contracts.</p>
                        <p className="text-xs text-muted-foreground mt-0.5">Stayful operates on a rolling monthly basis. You can pause or end management with 30 days notice.</p>
                      </div>
                    </div>
                  ),
                },
                {
                  emoji: "⚠",
                  question: "What are the realistic risks for this property?",
                  short: "Low-medium overall risk profile. STR outperforms long-let in every month of the year for this postcode.",
                  answer: (
                    <div>
                      <div className="grid gap-3 sm:grid-cols-2 mb-4">
                        {([
                          { name: "Seasonal variation", level: "Medium", color: "warning", text: "Income varies by month. Summer earns more. The quietest month in this postcode still outperforms long-let." },
                          { name: "Void periods", level: "Low", color: "success", text: "This postcode has strong year-round demand from hospitals, universities and local employers." },
                          { name: "Property damage", level: "Low", color: "success", text: "All bookings include guest damage protection. Stayful holds a security deposit on every booking." },
                          { name: "Regulation changes", level: "Low", color: "success", text: "No current Article 4 restrictions apply to this postcode. Stayful monitors regulatory changes continuously." },
                        ] as const).map((risk) => (
                          <div key={risk.name} className="rounded-lg border border-border bg-card p-3">
                            <div className="flex items-center justify-between mb-1">
                              <p className="text-xs font-semibold text-foreground">{risk.name}</p>
                              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded bg-${risk.color}/10 text-${risk.color}`}>{risk.level}</span>
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">{risk.text}</p>
                          </div>
                        ))}
                      </div>
                      <p className="text-sm text-muted-foreground">See the Risk section for a full breakdown of revenue consistency, seasonal variance and market demand scores.</p>
                    </div>
                  ),
                },
              ].map((faq, i) => {
                const isOpen = openFaqIndex === i;
                return (
                  <div key={i} className={`rounded-lg border bg-card overflow-hidden transition-colors ${isOpen ? "border-primary" : "border-border"}`}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
                      onClick={() => setOpenFaqIndex(isOpen ? null : i)}
                      aria-expanded={isOpen}
                    >
                      <span className="text-lg" aria-hidden="true">{faq.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground">{faq.question}</p>
                        {!isOpen && (
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">{faq.short}</p>
                        )}
                      </div>
                      <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-4 pt-0 border-t border-border/50">
                        <div className="pt-3">{faq.answer}</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
          )}

          </div>

          {/* Footer */}
          <footer className="border-t border-border bg-muted/30 py-8">
            <div className="mx-auto max-w-5xl px-6 text-center text-sm text-muted-foreground">
              <BrandMark
                funnel={funnel} width={100} height={35} className="mx-auto mb-4 h-8 w-auto opacity-60"
              />
              <p>
                &copy; {new Date().getFullYear()} {funnel ? funnelLabel(funnel) : "Stayful"}. All rights reserved.
              </p>
            </div>
          </footer>
        </div>
      </main>
      {/* Floating AI narrator — summarises the report aloud and helps decide.
          Member-only: it spends the member's credit on /api/speak and
          /api/summarise, neither of which a funnel prospect can reach. */}
      {!funnel && (
        <AnalyserNarrator
          result={r}
          deal={
            backHref && listing && listing.snapshot.canonicalUrl === urlListingRef.current && listing.snapshot.kind !== "str"
              ? {
                  type: listing.snapshot.kind === "sale" ? "purchase" : "r2r",
                  amount: listing.snapshot.price?.amount,
                  period: listing.snapshot.price?.period === "pcm" || listing.snapshot.price?.period === "pw" || listing.snapshot.price?.period === "total" ? listing.snapshot.price.period : undefined,
                }
              : null
          }
        />
      )}
      </>
    );
  }

  // ─── Form State (Default) ────────────────────────────────────────

  return (
    <main className="min-h-screen bg-background">
      {chargeSheet && (
        <DealChargeSheet
          view={chargeSheet}
          returnPath="/estimate"
          pay={payForAnalysisSheet}
          onDone={() => {
            setChargeSheet(null);
            if (reusedRef.current) return;
            void runSubmit();
          }}
          onClose={() => setChargeSheet(null)}
        />
      )}
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-primary py-12 sm:py-16 lg:py-20">
        <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-10"></div>
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-center text-center">
            <BrandMark
              funnel={funnel} width={180} height={60} className="mb-6 h-12 w-auto sm:h-14" priority
            />
            <h1 className="mb-4 text-3xl font-bold tracking-tight text-primary-foreground sm:text-4xl lg:text-5xl">
              Short-Term Rental Property Analyser
            </h1>
            <p className="mb-8 max-w-2xl text-lg text-primary-foreground/80">
              Get a comprehensive revenue analysis for your property. Compare
              short-term rental potential against traditional letting with real
              market data.
            </p>
          </div>
        </div>
      </section>

      {/* How It Works — compact 3-step explainer */}
      <section className="relative z-10 -mt-4 pb-4">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <p className="mb-3 text-sm font-semibold text-foreground">How this works</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">1</span>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <span className="font-semibold text-foreground">Enter your property.</span> Address, bedrooms, guest capacity, parking and outdoor space.
                </p>
              </div>
              <div className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">2</span>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <span className="font-semibold text-foreground">We pull live Airbnb data.</span> Up to 12 comparable properties near you with their actual 12-month earnings, via Airbtics.
                </p>
              </div>
              <div className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">3</span>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <span className="font-semibold text-foreground">Refine with your judgement.</span> Exclude any comp that doesn&apos;t match your property — the estimate updates instantly so you see your realistic figure alongside the market&apos;s top potential.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Form Section */}
      <section className="relative z-10 -mt-8 pb-12">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <Card className="mx-auto max-w-2xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Search className="h-5 w-5 text-primary" aria-hidden="true" />
                Analyse Your Property
              </CardTitle>
              {backHref && (
                <Link href={backHref} className="text-xs font-medium text-muted-foreground underline-offset-4 hover:underline">
                  ← {returnLabel(backHref)}
                </Link>
              )}
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-6">
                {/* Row 0: Paste a listing link — prefills everything below */}
                {listing ? (
                  <SourceListingCard
                    snapshot={listing.snapshot}
                    quick={listing.quick}
                    warnings={listing.warnings}
                    onChange={() => {
                      setListing(null);
                      setPurchasePrice("");
                      setAdvertisedRent("");
                    }}
                  />
                ) : (
                  // Member-only: pasting a listing calls /api/listing/resolve,
                  // which charges credit and needs a session.
                  !funnel && <ListingLinkBox onResolved={applyListing} />
                )}
                {listing && listing.snapshot.kind !== "str" && (
                  <div className="grid grid-cols-2 gap-4">
                    {listing.snapshot.kind === "sale" ? (
                      <div className="space-y-2">
                        <Label htmlFor="purchasePrice">Asking price (£)</Label>
                        <Input id="purchasePrice" type="number" inputMode="numeric" min={0} step={1000} value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} placeholder="e.g. 220000" />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <Label htmlFor="advertisedRent">Advertised rent (£ pcm)</Label>
                        <Input id="advertisedRent" type="number" inputMode="numeric" min={0} step={25} value={advertisedRent} onChange={(e) => setAdvertisedRent(e.target.value)} placeholder="e.g. 1200" />
                      </div>
                    )}
                    <p className="self-end text-xs text-muted-foreground">Used for the deal maths in your report. Change it to what you would offer.</p>
                  </div>
                )}

                {/* Row 1: Address entry — auto (Google Places) or manual fallback */}
                {entryMode === "auto" && !selectedAutoAddress && (
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2">
                      <Search className="h-4 w-4" aria-hidden="true" />
                      Find your property
                    </Label>
                    <AddressAutocomplete
                      // Bills the lookup to the funnel's owner instead of the
                      // house. Without this the branch in the autocomplete
                      // route that exists to do exactly that was unreachable,
                      // so every lead typing an address put a few pence on our
                      // bill on a page the customer is monetising — while
                      // funnels/cost.ts prices that session INTO their per-lead
                      // figure. A preview is not a lead and stays house spend.
                      funnelToken={funnel && !funnel.preview ? funnel.token : undefined}
                      onSelect={(r) => {
                        setAddress(r.address);
                        setPostcode(r.postcode);
                        setSelectedAutoAddress(r);
                      }}
                      onUseManual={(typedQuery) => {
                        const parsed = splitAddressAndPostcode(typedQuery);
                        setAddress(parsed.address || typedQuery);
                        setPostcode(parsed.postcode);
                        setEntryMode("manual");
                      }}
                    />
                  </div>
                )}

                {entryMode === "auto" && selectedAutoAddress && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                          <p className="text-sm font-medium text-foreground truncate">
                            {selectedAutoAddress.address}
                          </p>
                        </div>
                        {selectedAutoAddress.postcode && (
                          <p className="mt-0.5 pl-6 text-xs text-muted-foreground">
                            {selectedAutoAddress.postcode}
                          </p>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedAutoAddress(null);
                          setAddress("");
                          setPostcode("");
                        }}
                      >
                        Change
                      </Button>
                    </div>
                    {/* If postcode wasn't detected, show an inline input so the user can supply it */}
                    {!selectedAutoAddress.postcode && (
                      <div className="rounded-lg border border-warning/50 bg-warning/5 px-3 py-2.5 space-y-1.5">
                        <p className="text-xs font-medium text-foreground">
                          We couldn&apos;t detect the postcode from the selected address.
                        </p>
                        <div className="flex items-center gap-2">
                          <Label htmlFor="postcode-fallback" className="text-xs text-muted-foreground shrink-0">
                            Postcode:
                          </Label>
                          <Input
                            id="postcode-fallback"
                            placeholder="e.g. M4 7FE"
                            required
                            value={postcode}
                            onChange={(e) => setPostcode(e.target.value)}
                            className="max-w-[140px]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {entryMode === "manual" && (
                  <div className="space-y-2">
                    <Label htmlFor="address" className="flex items-center gap-2">
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                      Full Property Address
                    </Label>
                    <Input
                      id="address"
                      placeholder="e.g. 123 High Street"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => { setEntryMode("auto"); setSelectedAutoAddress(null); }}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Use address search instead
                    </button>
                  </div>
                )}

                {/* Row 2: Postcode (manual or auto-with-missing-postcode) | Property Type */}
                <div className="grid grid-cols-2 gap-4">
                  {entryMode === "manual" ? (
                    <div className="space-y-2">
                      <Label htmlFor="postcode" className="flex items-center gap-2">
                        <MapPin className="h-4 w-4" aria-hidden="true" />
                        Postcode
                      </Label>
                      <Input
                        id="postcode"
                        placeholder="e.g. M4 7FE"
                        required
                        value={postcode}
                        onChange={(e) => setPostcode(e.target.value)}
                      />
                    </div>
                  ) : (
                    <div />
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="propertyType" className="flex items-center gap-2">
                      <Home className="h-4 w-4" aria-hidden="true" />
                      Property Type
                    </Label>
                    <select
                      id="propertyType"
                      value={propertyType}
                      onChange={(e) => setPropertyType(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <option value="Flat">Flat</option>
                      <option value="Terraced">Terraced</option>
                      <option value="Semi-detached">Semi-detached</option>
                      <option value="Detached">Detached</option>
                    </select>
                  </div>
                </div>

                {/* Row 3: Bedrooms | Bathrooms | Max Guests (auto) */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="bedrooms" className="flex items-center gap-2">
                      <BedDouble className="h-4 w-4" aria-hidden="true" />
                      Bedrooms
                    </Label>
                    <Input
                      type="number"
                      id="bedrooms"
                      min={0}
                      max={5}
                      required
                      value={bedrooms}
                      onChange={(e) => setBedrooms(e.target.value)}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="guests" className="flex items-center gap-2">
                      <Users className="h-4 w-4" aria-hidden="true" />
                      Max Guests
                    </Label>
                    <Input
                      type="number"
                      id="guests"
                      min={1}
                      max={16}
                      required
                      value={guests}
                      onChange={(e) => setGuests(e.target.value)}
                    />
                    <p className="text-[11px] text-muted-foreground">Auto-calculated from bedrooms</p>
                  </div>
                </div>

                {/* Row 3b: Bathrooms */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="bathrooms" className="flex items-center gap-2">
                      <Droplets className="h-4 w-4" aria-hidden="true" />
                      Bathrooms
                    </Label>
                    <Input
                      type="number"
                      id="bathrooms"
                      min={0}
                      max={5}
                      required
                      value={bathrooms}
                      onChange={(e) => setBathrooms(e.target.value)}
                    />
                  </div>
                </div>

                {/* Row 4: Parking | Outdoor Space */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="parking" className="flex items-center gap-2">
                      <Car className="h-4 w-4" aria-hidden="true" />
                      Parking
                    </Label>
                    <select
                      id="parking"
                      value={parking}
                      onChange={(e) => setParking(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <option value="no_parking">No parking available</option>
                      <option value="on_street">Free on-street only</option>
                      <option value="allocated">Allocated space (flat/apartment bay)</option>
                      <option value="garage">Single garage</option>
                      <option value="driveway_1">Driveway (1 car)</option>
                      <option value="driveway_2">Driveway (2+ cars)</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="outdoorSpace" className="flex items-center gap-2">
                      <Palmtree className="h-4 w-4" aria-hidden="true" />
                      Outdoor Space
                    </Label>
                    <select
                      id="outdoorSpace"
                      value={outdoorSpace}
                      onChange={(e) => setOutdoorSpace(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <option value="none">None</option>
                      <option value="balcony">Balcony or terrace</option>
                      <option value="garden">Private garden</option>
                      <option value="roof_terrace">Roof terrace</option>
                    </select>
                  </div>
                </div>

                {funnel && (
                  <div className="space-y-2">
                    <Label htmlFor="lead-name">Your name</Label>
                    <Input
                      id="lead-name"
                      type="text"
                      required
                      placeholder="Jane Smith"
                      value={leadName}
                      onChange={(e) => setLeadName(e.target.value)}
                      autoComplete="name"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email">
                    Email
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                </div>

                {funnel && (
                  <div className="space-y-2">
                    <Label htmlFor="lead-phone">
                      Phone <span className="font-normal text-muted-foreground">(optional)</span>
                    </Label>
                    <Input
                      id="lead-phone"
                      type="tel"
                      placeholder="07700 900000"
                      value={leadPhone}
                      onChange={(e) => setLeadPhone(e.target.value)}
                      autoComplete="tel"
                    />
                  </div>
                )}

                {funnel && (
                  <label className="flex items-start gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      required
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span>
                      {consentText(funnel.brand)}{" "}
                      {funnel.brand.privacyUrl ? (
                        <a href={funnel.brand.privacyUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                          Read their privacy policy
                        </a>
                      ) : null}
                    </span>
                  </label>
                )}

                {/* Renders nothing when no site key is set, so a funnel that
                    was live before Turnstile existed is unchanged. */}
                {funnel && !funnel.preview && (
                  <TurnstileWidget
                    siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? null}
                    onToken={setTurnstileToken}
                  />
                )}

                {error && (
                  <div className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    {error}
                  </div>
                )}

                {/* Member-only: prices the run against the member's own credit
                    and links to /upgrade. A funnel prospect has neither, and
                    the depth is the funnel owner's choice, not theirs. */}
                {!funnel && <ReportOptions enhanced={enhanced} onChange={setEnhanced} disabled={loading} />}
                <Button type="submit" className="w-full" disabled={loading}>
                  <Search className="mr-2 h-4 w-4" aria-hidden="true" />
                  Get Free Analysis
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border bg-muted/30 py-8">
        <div className="mx-auto max-w-7xl px-4 text-center text-sm text-muted-foreground sm:px-6 lg:px-8">
          <BrandMark
            funnel={funnel} width={100} height={35} className="mx-auto mb-4 h-8 w-auto opacity-60"
          />
          <p>
            &copy; {new Date().getFullYear()} {funnel ? funnelLabel(funnel) : "Stayful"}. All rights reserved.
          </p>
          <p className="mt-2">
            Data sourced from Airbtics, PropertyData, Google Places, Ticketmaster,
            and public market research.
          </p>
        </div>
      </footer>
    </main>
  );
}
