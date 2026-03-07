import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { 
  TrendingUp, AlertTriangle, Target, Activity, Zap,
  Menu, Moon, Sun, LogIn, ArrowRight, Shield, TrendingDown,
  Flame, Eye, Clock, AlertCircle, CheckCircle2,
  Wifi, WifiOff, User,
  ChevronDown, ChevronUp, Globe, BarChart2, Gauge,
  HelpCircle, X
} from 'lucide-react'
import { Footer } from '@/components/layout/Footer'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { useThemeStore } from '@/stores/themeStore'
import { useAuthStore } from '@/stores/authStore'
import { gexApi } from '@/api/gex'
import { webClient } from '@/api/client'

// Session status interface
interface SessionStatus {
  appSession: 'active' | 'missing'
  brokerSession: 'active' | 'missing'
  liveFeed: 'connected' | 'delayed' | 'unavailable'
  dataConfidence: number
}

// Intelligence data structures
interface BuyerEdgeScore {
  score: number | null
  label: 'Poor' | 'Cautious' | 'Neutral' | 'Favorable' | 'Strong' | 'Unavailable'
  confidence: number
  positives: Array<{ factor: string; impact: number; reason: string }>
  negatives: Array<{ factor: string; impact: number; reason: string }>
  verdict: string
  dataCompleteness: string
  dataSource: 'live' | 'derived' | 'unavailable'
}

interface ExpectedMove {
  movePts: number
  movePct: number
  requiredMoves: Array<{ strike: number; type: 'CE' | 'PE'; moveNeeded: number; movePct: number }>
  conclusion: string
  confidence: number
}

interface VolatilityRegime {
  ivRank: number | null
  ivPercentile: number | null
  thetaPressure: 'Low' | 'Moderate' | 'High' | 'Extreme'
  ivCrushRisk: 'Low' | 'Moderate' | 'High'
  expiryRisk: string
  daysToExpiry: number
}

interface GammaContext {
  supportZone: { low: number; high: number } | null
  resistanceZone: { low: number; high: number } | null
  pinZone: number | null
  accelerationZone: { above: number; below: number } | null
  interpretation: string
}

interface StrikeIntelligence {
  strike: number
  type: 'CE' | 'PE'
  score: number
  rank: number
  reasons: string[]
  keyRisk: string
  oi: number
  gex: number
  distanceFromSpot: number
}

interface RiskFlag {
  type: 'warning' | 'danger' | 'info'
  category: string
  message: string
  severity: number
}

// ─── New Backend Fields ────────────────────────────────────────────────────────
interface IntradayBias {
  direction: 'Bullish' | 'Bearish' | 'Neutral'
  score: number
  signals_aligned: number
  total_signals: number
  confidence_pct: number
  details: Array<{ name: string; value: number; weight: number; formula: string }>
  formula: string
}

interface ExpectedMoveData {
  points: number | null
  pct: number | null
  upper: number | null
  lower: number | null
  dte: number | null
  atm_iv: number | null
  formula_used: string
}

interface VolRegimeLabelData {
  label: 'IV Crush' | 'Expanding' | 'Quiet' | 'Normal' | 'N/A'
  iv: number | null
  hv20: number | null
  ratio: number | null
  formula: string
}

type MathTooltips = Record<string, string>

// ─── Alpha Module Interfaces ───────────────────────────────────────────────────
interface GapIntelligence {
  overnight_score: number
  sentiment: string
  probabilities: { gap_up: number; gap_down: number; flat: number }
  factors: Record<string, { value: number; change?: number; unit: string; label: string; contribution: number }>
  data_source: 'live' | 'demo'
}

interface SqueezeData {
  squeeze_probability: number
  squeeze_active: boolean
  squeeze_regime: 'Safe' | 'Caution' | 'Danger' | 'Unknown'
  in_danger_zone: boolean
  danger_zone_range: { low: number; high: number } | null
  gex_zscore: number
  total_net_gex: number
  neg_gex_strikes: number[]
}

interface FlowData {
  flow_state: 'Neutral' | 'Absorption' | 'Diverging' | 'Breakout Imminent' | 'Unknown'
  ignition_detected: boolean
  ignition_direction: 'UP' | 'DOWN' | null
  absorption_level: number | null
  cvd_trend: 'Bullish' | 'Bearish' | 'Neutral' | 'Unknown'
  cvd_delta: number
  cvd_series: Array<{ time: string; cvd: number; ignition: boolean }>
}

interface NewsEvent {
  title: string
  description: string
  link: string
}

interface NewsIntelligence {
  bias: 'Bullish' | 'Bearish' | 'Neutral'
  score: number
  reason: string
  events: NewsEvent[]
}

interface QuantRecommendation {
  available: boolean
  reason?: string
  trade?: string
  symbol?: string
  strike?: number
  option_type?: string
  direction?: string
  levels?: {
    entry: number
    entry_type: string
    target: number
    stop_loss: number
    expected_move_pts: number
  }
  confidence?: number
  justification?: string
  vol_status?: string
}

interface AlphaRibbon {
  gap: string
  squeeze: string
  flow: string
  high_confidence_alert: boolean
  signals_aligned: number
}

export default function Home() {
  const { mode, toggleMode } = useThemeStore()
  const { user, isAuthenticated } = useAuthStore()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [segment, setSegment] = useState<'NSE' | 'MCX'>('NSE')
  const [symbol, setSymbol] = useState('NIFTY')
  const [loading, setLoading] = useState(false)
  
  // Session status
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>({
    appSession: 'missing',
    brokerSession: 'missing',
    liveFeed: 'unavailable',
    dataConfidence: 0
  })
  
  // Intelligence state
  const [buyerEdge, setBuyerEdge] = useState<BuyerEdgeScore | null>(null)
  const [expectedMove, setExpectedMove] = useState<ExpectedMove | null>(null)
  const [volRegime, setVolRegime] = useState<VolatilityRegime | null>(null)
  const [gammaContext, setGammaContext] = useState<GammaContext | null>(null)
  const [topStrikes, setTopStrikes] = useState<StrikeIntelligence[]>([])
  const [riskFlags, setRiskFlags] = useState<RiskFlag[]>([])

  // New intelligence state
  const [intradayBias, setIntradayBias] = useState<IntradayBias | null>(null)
  const [expectedMoveData, setExpectedMoveData] = useState<ExpectedMoveData | null>(null)
  const [volRegimeLabelData, setVolRegimeLabelData] = useState<VolRegimeLabelData | null>(null)
  const [mathTooltips, setMathTooltips] = useState<MathTooltips>({})
  const [tradeGuidance, setTradeGuidance] = useState<string | null>(null)
  const [quantRecommendation, setQuantRecommendation] = useState<QuantRecommendation | null>(null)
  const [newsIntelligence, setNewsIntelligence] = useState<NewsIntelligence | null>(null)

  // Auth check + stale banner state
  const [isCheckingSession, setIsCheckingSession] = useState(true)
  const [staleBanner, setStaleBanner] = useState(false)
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<string | null>(null)

  // Alpha Module state
  const [alphaGap, setAlphaGap] = useState<GapIntelligence | null>(null)
  const [alphaSqueeze, setAlphaSqueeze] = useState<SqueezeData | null>(null)
  const [alphaFlow, setAlphaFlow] = useState<FlowData | null>(null)
  const [alphaRibbon, setAlphaRibbon] = useState<AlphaRibbon | null>(null)
  const [gapExpanded, setGapExpanded] = useState(false)
  const [flowExpanded, setFlowExpanded] = useState(false)

  const navLinks = [
    { href: '/', label: 'Home', internal: true },
    { href: '/faq', label: 'FAQ', internal: true },
    { href: '/tools', label: 'Tools', internal: true },
  ]

  // Check session status on mount and when auth changes
  useEffect(() => {
    checkSessionStatus()
  }, [isAuthenticated, user])

  useEffect(() => {
    // Always load intelligence - API handles fallback to historical data
    loadIntelligence()
    loadAlphaModules()
  }, [symbol, segment])

  const loadAlphaModules = useCallback(async () => {
    try {
      const exchange = segment === 'NSE' ? 'NFO' : 'MCX'
      const expiries = await gexApi.getExpiries(exchange, symbol)
      if (!expiries.expiries?.length) return
      const expiry = expiries.expiries[0]
      const url = `/api/v1/alpha/combined?underlying=${symbol}&exchange=${exchange}&expiry_date=${expiry}`
      const res = await webClient.get(url)
      const data = res.data

      if (data.gap?.status === 'success') setAlphaGap(data.gap)
      if (data.squeeze?.status !== 'error') setAlphaSqueeze(data.squeeze)
      if (data.flow?.status !== 'error') setAlphaFlow(data.flow)
      if (data.combined) setAlphaRibbon(data.combined.ribbon ? {
        ...data.combined.ribbon,
        high_confidence_alert: data.combined.high_confidence_alert,
        signals_aligned: data.combined.signals_aligned
      } : null)
    } catch (err) {
      // Graceful degradation — alpha modules are additive
      console.warn('Alpha modules unavailable, continuing with base intelligence', err)
    }
  }, [symbol, segment])

  const checkSessionStatus = async () => {
    // First check Zustand store (fast path)
    const appSession = isAuthenticated ? 'active' : 'missing'
    const brokerSession = (user?.broker && user?.isLoggedIn) ? 'active' : 'missing'
    const liveFeed = brokerSession === 'active' ? 'connected' : 'unavailable'
    
    setSessionStatus({
      appSession,
      brokerSession,
      liveFeed,
      dataConfidence: brokerSession === 'active' ? 100 : 0
    })

    // If store shows no session, verify with backend (handles race condition)
    if (brokerSession === 'missing') {
      try {
        const response = await fetch('/auth/session-status', {
          credentials: 'include',
        })
        
        if (response.ok) {
          const data = await response.json()
          
          // Backend says we're logged in with broker, but store doesn't know yet
          if (data.status === 'success' && data.logged_in && data.broker) {
            // Update session status based on backend truth
            setSessionStatus({
              appSession: 'active',
              brokerSession: 'active',
              liveFeed: 'connected',
              dataConfidence: 100
            })
          }
        }
      } catch (error) {
        // If backend check fails, trust the store state
        console.error('Failed to verify session with backend:', error)
      }
    }
    // Auth check complete — safe to show nav regardless of result
    setIsCheckingSession(false)
  }

  const loadIntelligence = async () => {
    setLoading(true)
    try {
      const exchange = segment === 'NSE' ? 'NFO' : 'MCX'
      
      console.log('Fetching expiries for:', { exchange, symbol })
      const expiries = await gexApi.getExpiries(exchange, symbol)
      
      if (!expiries.expiries || expiries.expiries.length === 0) {
        console.warn('No expiries available')
        setFallbackData()
        return
      }

      const nearestExpiry = expiries.expiries[0]
      
      console.log('Calling intelligence API:', { symbol, exchange, nearestExpiry })
      
      // Call the unified intelligence API using webClient (session-based auth)
      const response = await webClient.get(
        `/api/v1/intelligence/buyer-edge?underlying=${symbol}&exchange=${exchange}&expiry_date=${nearestExpiry}`
      )

      console.log('Intelligence API response:', response.data)

      const intelligence = response.data

      if (intelligence.status === 'error') {
        console.error('Intelligence API error:', intelligence.message)
        setFallbackData()
        return
      }

      // CRITICAL: Accept ANY valid response, including historical/Strategic Baseline data
      if (!intelligence.score && intelligence.score !== 0) {
        console.warn('No score in response, but continuing with available data')
      }

      // Map API response to UI state
      setBuyerEdge({
        score: intelligence.score !== null && intelligence.score !== undefined ? intelligence.score : null,
        label: mapRegimeToLabel(intelligence.regime),
        confidence: intelligence.confidence || 0,
        positives: extractPositives(intelligence.pillars || {}),
        negatives: extractNegatives(intelligence.pillars || {}),
        verdict: intelligence.narrative || 'Analyzing market conditions...',
        dataCompleteness: `${intelligence.confidence || 0}% confidence`,
        dataSource: mapDataSource(intelligence.data_source)
      })

      // Wire new backend fields
      if (intelligence.intraday_bias) setIntradayBias(intelligence.intraday_bias)
      if (intelligence.expected_move) setExpectedMoveData(intelligence.expected_move)
      if (intelligence.vol_regime_label) setVolRegimeLabelData(intelligence.vol_regime_label)
      if (intelligence.math_tooltips) setMathTooltips(intelligence.math_tooltips)
      if (intelligence.trade_guidance) setTradeGuidance(intelligence.trade_guidance)
      if (intelligence.quant_recommendation) setQuantRecommendation(intelligence.quant_recommendation)
      if (intelligence.news_intelligence) setNewsIntelligence(intelligence.news_intelligence)

      // Stale data banner
      const src = mapDataSource(intelligence.data_source)
      setStaleBanner(src === 'unavailable')

      // Timestamp
      setLastUpdated(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }))

      // Update session status with data source
      setSessionStatus(prev => ({
        ...prev,
        dataConfidence: intelligence.confidence || 0
      }))

      // Extract pillar data for display
      const pillars = intelligence.pillars || {}
      
      // Volatility Regime (from Vol pillar)
      if (pillars.volatility) {
        setVolRegime({
          ivRank: pillars.volatility.score,
          ivPercentile: pillars.volatility.score,
          thetaPressure: getThetaPressure(intelligence.regime),
          ivCrushRisk: getIVCrushRisk(pillars.volatility.score),
          expiryRisk: getExpiryRisk(intelligence.regime),
          daysToExpiry: 0
        })
      }

      // Gamma Context (from Structure pillar)
      if (pillars.structure || intelligence.gamma_flip) {
        setGammaContext({
          supportZone: intelligence.gamma_flip ? { low: intelligence.gamma_flip - 100, high: intelligence.gamma_flip } : null,
          resistanceZone: intelligence.gamma_flip ? { low: intelligence.gamma_flip, high: intelligence.gamma_flip + 100 } : null,
          pinZone: intelligence.gamma_flip,
          accelerationZone: intelligence.gamma_flip ? { 
            above: intelligence.gamma_flip + 150, 
            below: intelligence.gamma_flip - 150 
          } : null,
          interpretation: `Gamma flip at ${intelligence.gamma_flip || 'N/A'}. ${intelligence.narrative || ''}`
        })
      }

      // Clear old data structures (not used with new API)
      setExpectedMove(null)
      setTopStrikes([])
      setRiskFlags([])

    } catch (error: any) {
      console.error('❌ CRITICAL: Failed to load intelligence')
      console.error('Error type:', error.constructor.name)
      console.error('Error message:', error.message)
      console.error('Error response:', error.response?.data)
      console.error('Error status:', error.response?.status)
      console.error('Full error:', error)
      
      // Set error message in UI
      setBuyerEdge({
        score: null,
        label: 'Unavailable',
        confidence: 0,
        positives: [],
        negatives: [],
        verdict: `⚠️ API Error: ${error.message || 'Unknown error'}. Check console for details.`,
        dataCompleteness: 'Error',
        dataSource: 'unavailable'
      })
    } finally {
      setLoading(false)
    }
  }

  // Helper functions to map API response to UI
  const mapRegimeToLabel = (regime: string): 'Poor' | 'Cautious' | 'Neutral' | 'Favorable' | 'Strong' | 'Unavailable' => {
    if (regime === 'Explosive Convexity') return 'Strong'
    if (regime === 'High Buyer Edge') return 'Favorable'
    if (regime === 'Scalp Territory') return 'Neutral'
    if (regime === 'Theta Trap') return 'Cautious'
    if (regime === 'Avoid Buying') return 'Poor'
    return 'Unavailable'
  }

  const mapDataSource = (source: string): 'live' | 'derived' | 'unavailable' => {
    if (source === 'live') return 'live'
    if (source === 'historical') return 'derived'
    return 'unavailable'
  }

  const extractPositives = (pillars: any): Array<{ factor: string; impact: number; reason: string }> => {
    const positives = []
    if (pillars.structure?.score > 70) {
      positives.push({
        factor: 'Gamma Structure',
        impact: Math.round(pillars.structure.contribution || 0),
        reason: 'Favorable gamma positioning for buyers'
      })
    }
    if (pillars.volatility?.score > 70) {
      positives.push({
        factor: 'Volatility Premium',
        impact: Math.round(pillars.volatility.contribution || 0),
        reason: 'IV below historical average - cheap premiums'
      })
    }
    if (pillars.flow?.score > 70) {
      positives.push({
        factor: 'Delta Flow',
        impact: Math.round(pillars.flow.contribution || 0),
        reason: 'Positive momentum indicators'
      })
    }
    return positives
  }

  const extractNegatives = (pillars: any): Array<{ factor: string; impact: number; reason: string }> => {
    const negatives = []
    if (pillars.structure?.score < 40) {
      negatives.push({
        factor: 'Gamma Structure',
        impact: Math.round(35 - (pillars.structure.contribution || 0)),
        reason: 'Unfavorable gamma positioning - mean reversion zone'
      })
    }
    if (pillars.volatility?.score < 40) {
      negatives.push({
        factor: 'Volatility Premium',
        impact: Math.round(30 - (pillars.volatility.contribution || 0)),
        reason: 'IV above historical average - expensive premiums'
      })
    }
    return negatives
  }

  const getThetaPressure = (regime: string): 'Low' | 'Moderate' | 'High' | 'Extreme' => {
    if (regime === 'Avoid Buying' || regime === 'Theta Trap') return 'Extreme'
    if (regime === 'Scalp Territory') return 'High'
    return 'Moderate'
  }

  const getIVCrushRisk = (volScore: number): 'Low' | 'Moderate' | 'High' => {
    if (volScore < 40) return 'High'
    if (volScore < 70) return 'Moderate'
    return 'Low'
  }

  const getExpiryRisk = (regime: string): string => {
    if (regime === 'Avoid Buying') return 'Extreme theta burn - avoid buying'
    if (regime === 'Theta Trap') return 'High decay risk - manage position sizing'
    return 'Manageable decay with proper timing'
  }

  const setFallbackData = () => {
    // Show a neutral message - don't force login for historical data
    const verdict = 'Loading market intelligence... If data is unavailable, historical analysis will be displayed.'
    const label: 'Poor' | 'Cautious' | 'Neutral' | 'Favorable' | 'Strong' | 'Unavailable' = 'Unavailable'

    setBuyerEdge({
      score: null,
      label,
      confidence: 0,
      positives: [],
      negatives: [],
      verdict,
      dataCompleteness: 'Initializing...',
      dataSource: 'unavailable'
    })
  }

  const getScoreColor = (score: number | null) => {
    if (score === null) return 'text-muted-foreground'
    if (score >= 75) return 'text-green-500'
    if (score >= 60) return 'text-blue-500'
    if (score >= 45) return 'text-yellow-500'
    if (score >= 30) return 'text-orange-500'
    return 'text-red-500'
  }


  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Navbar */}
      <header className="sticky top-0 z-30 h-16 w-full border-b bg-background/90 backdrop-blur">
        <nav className="container mx-auto px-4 flex h-full items-center justify-between">
          <div className="flex items-center gap-2">
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild className="lg:hidden">
                <Button variant="ghost" size="icon" aria-label="Open menu">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-80">
                <div className="flex items-center gap-2 mb-8">
                  <img src="/zta-logo.svg" alt="ZeroTouchAlgo" className="h-8 w-8" />
                  <span className="text-xl font-semibold">ZeroTouchAlgo</span>
                </div>
                <div className="flex flex-col gap-2">
                  {navLinks.map((link) => (
                    <Link
                      key={link.href}
                      to={link.href}
                      className="flex items-center gap-2 px-4 py-2 rounded-md hover:bg-accent"
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      {link.label}
                    </Link>
                  ))}
                </div>
              </SheetContent>
            </Sheet>

            <Link to="/" className="flex items-center gap-2">
              <img src="/zta-logo.svg" alt="ZeroTouchAlgo" className="h-8 w-8" />
              <span className="text-xl font-bold hidden sm:inline">ZeroTouchAlgo</span>
            </Link>
          </div>

          <div className="hidden lg:flex items-center gap-1">
            {navLinks.map((link) => (
              <Link key={link.href} to={link.href}>
                <Button variant="ghost" size="sm">
                  {link.label}
                </Button>
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {isCheckingSession ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border/40 text-xs text-muted-foreground">
                <div className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
                Connecting...
              </div>
            ) : isAuthenticated && user ? (
              <Link to="/dashboard">
                <Button size="sm" variant="outline">
                  <User className="mr-2 h-4 w-4" />
                  {user.username}
                </Button>
              </Link>
            ) : (
              <Link to="/login">
                <Button size="sm">
                  <LogIn className="mr-2 h-4 w-4" />
                  Login
                </Button>
              </Link>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleMode}
              aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {mode === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </Button>
          </div>
        </nav>
      </header>

      {/* ────────────────────────────────
           HIGH-DENSITY DECISION HEADER
          ─────────────────────────────── */}
      <div className="border-b bg-gradient-to-b from-background to-muted/20 shadow-md">
        {/* Stale data banner */}
        {staleBanner && (
          <div className="flex items-center justify-between px-4 py-2 bg-yellow-500/10 border-b border-yellow-500/30 text-xs">
            <div className="flex items-center gap-2 text-yellow-600 dark:text-yellow-400 font-medium">
              <AlertTriangle className="h-3.5 w-3.5" />
              OI Data Stale — Defaulting to Price Action + VWAP Analysis
            </div>
            <button onClick={() => setStaleBanner(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="container mx-auto px-4 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-center">

            {/* LEFT: Instrument + LTP + Regime Tag */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2 p-1 bg-card/80 border border-border/50 rounded-xl backdrop-blur-sm">
                  <button
                    onClick={() => { setSegment('NSE'); setSymbol('NIFTY') }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      segment === 'NSE' ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >NSE</button>
                  <button
                    onClick={() => { setSegment('MCX'); setSymbol('GOLDM') }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      segment === 'MCX' ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >MCX</button>
                </div>
                <select
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-border/50 bg-card/80 text-sm font-bold text-foreground focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                >
                  {segment === 'NSE' ? (
                    <>
                      <option value="NIFTY">NIFTY</option>
                      <option value="BANKNIFTY">BANKNIFTY</option>
                      <option value="FINNIFTY">FINNIFTY</option>
                    </>
                  ) : (
                    <>
                      <option value="GOLDM">GOLDM</option>
                      <option value="CRUDEOIL">CRUDEOIL</option>
                      <option value="SILVER">SILVER</option>
                    </>
                  )}
                </select>
              </div>

              {/* Instrument name + spot price */}
              <div className="space-y-1">
                <div className="flex items-baseline gap-3">
                  <span className="text-2xl font-black tracking-tight font-mono">
                    {buyerEdge?.score !== null && buyerEdge?.score !== undefined
                      ? `${symbol}` : symbol}
                  </span>
                  {gammaContext?.pinZone && (
                    <span className="text-3xl font-bold text-muted-foreground font-mono">
                      {gammaContext.pinZone.toLocaleString()}
                    </span>
                  )}
                </div>
                {/* Market Regime Tag */}
                <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                  buyerEdge?.label === 'Strong' ? 'bg-green-500/15 border-green-500/40 text-green-400' :
                  buyerEdge?.label === 'Favorable' ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400' :
                  buyerEdge?.label === 'Neutral' ? 'bg-yellow-500/15 border-yellow-500/40 text-yellow-400' :
                  buyerEdge?.label === 'Cautious' ? 'bg-orange-500/15 border-orange-500/40 text-orange-400' :
                  buyerEdge?.label === 'Poor' ? 'bg-red-500/15 border-red-500/40 text-red-400' :
                  'bg-muted/30 border-border/30 text-muted-foreground'
                }`}>
                  <div className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                  {buyerEdge?.label === 'Strong' ? 'Explosive Convexity' :
                   buyerEdge?.label === 'Favorable' ? 'High Buyer Edge' :
                   buyerEdge?.label === 'Neutral' ? 'Scalp Territory' :
                   buyerEdge?.label === 'Cautious' ? 'Theta Trap' :
                   buyerEdge?.label === 'Poor' ? 'Avoid Buying' :
                   loading ? 'Analyzing...' : 'Market Status'}
                </div>
              </div>
            </div>

            {/* CENTER: Large BIAS CARD */}
            <div className="flex flex-col items-center justify-center">
              <div className={`relative w-full max-w-xs rounded-2xl border p-6 text-center backdrop-blur-xl shadow-2xl transition-all ${
                intradayBias?.direction === 'Bullish'
                  ? 'bg-green-500/10 border-green-500/40 shadow-green-500/10'
                  : intradayBias?.direction === 'Bearish'
                  ? 'bg-red-500/10 border-red-500/40 shadow-red-500/10'
                  : 'bg-card/60 border-border/40'
              }`}>
                <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2">Intraday Bias</div>
                <div className={`text-5xl font-black tracking-tight mb-1 ${
                  intradayBias?.direction === 'Bullish' ? 'text-green-400' :
                  intradayBias?.direction === 'Bearish' ? 'text-red-400' :
                  'text-muted-foreground'
                }`}>
                  {loading ? '...' : (intradayBias?.direction ?? 'N/A')}
                </div>
                <div className="text-xs text-muted-foreground font-mono">
                  {intradayBias ? (
                    <span>
                      <span className="font-bold text-foreground">{intradayBias.confidence_pct}%</span> confidence
                       ·  {intradayBias.signals_aligned}/{intradayBias.total_signals} signals aligned
                    </span>
                  ) : loading ? 'Computing...' : 'Waiting for data'}
                </div>
                {/* Tooltip trigger */}
                {mathTooltips?.intraday_bias && (
                  <button
                    className="absolute top-2 right-2 text-muted-foreground/50 hover:text-muted-foreground"
                    onClick={() => setActiveTooltip(activeTooltip === 'bias' ? null : 'bias')}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                  </button>
                )}
                {activeTooltip === 'bias' && (
                  <div className="absolute z-50 top-10 right-2 w-72 p-3 rounded-xl bg-popover border border-border shadow-2xl text-left text-xs font-mono text-muted-foreground">
                    <p className="font-bold text-foreground mb-1">Why this bias?</p>
                    <p>{mathTooltips.intraday_bias}</p>
                    <button className="mt-2 text-[10px] text-primary" onClick={() => setActiveTooltip(null)}>Close</button>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: Session Status + Last Update */}
            <div className="flex flex-col items-end gap-3">
              <div className="flex items-center gap-2">
                {sessionStatus.brokerSession === 'active' ? (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-green-500/15 border border-green-500/40 text-xs font-bold text-green-400">
                    <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                    Broker Connected
                  </div>
                ) : sessionStatus.appSession === 'active' ? (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-500/15 border border-blue-500/40 text-xs font-bold text-blue-400">
                    <div className="w-2 h-2 rounded-full bg-blue-400" />
                    App Session Active
                  </div>
                ) : (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-muted/30 border border-border/40 text-xs font-bold text-muted-foreground">
                    <div className="w-2 h-2 rounded-full bg-muted-foreground" />
                    {isCheckingSession ? 'Connecting...' : 'Not Connected'}
                  </div>
                )}
                {sessionStatus.liveFeed === 'connected' ? (
                  <Wifi className="h-4 w-4 text-green-400" />
                ) : (
                  <WifiOff className="h-4 w-4 text-muted-foreground" />
                )}
              </div>

              {lastUpdated && (
                <div className="text-xs text-muted-foreground font-mono">
                  <Clock className="h-3 w-3 inline mr-1" />
                  Updated {lastUpdated}
                </div>
              )}

              <div className="text-xs text-muted-foreground">
                Data: <span className={`font-bold ${
                  buyerEdge?.dataSource === 'live' ? 'text-green-400' :
                  buyerEdge?.dataSource === 'derived' ? 'text-yellow-400' :
                  'text-muted-foreground'
                }`}>
                  {buyerEdge?.dataSource === 'live' ? '🟢 Live' :
                   buyerEdge?.dataSource === 'derived' ? '🟡 Historical Baseline' :
                   '⚪ Offline'}
                </span>
              </div>

              {/* Data confidence bar */}
              <div className="w-full max-w-[160px]">
                <div className="flex justify-between text-[10px] text-muted-foreground mb-1">
                  <span>Data Confidence</span>
                  <span className="font-bold">{sessionStatus.dataConfidence}%</span>
                </div>
                <div className="h-1.5 bg-muted/50 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      sessionStatus.dataConfidence > 80 ? 'bg-green-500' :
                      sessionStatus.dataConfidence > 40 ? 'bg-yellow-500' : 'bg-muted'
                    }`}
                    style={{ width: `${sessionStatus.dataConfidence}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* ────── SECTION 2: KEY LEVELS BAR ────── */}
          <div className="mt-6 pt-6 border-t border-border/40">
            <div className="flex flex-wrap items-center justify-between gap-6 px-4 py-3 rounded-2xl bg-card/60 backdrop-blur-xl border border-white/5 shadow-2xl">
              <div className="flex items-center gap-8 divide-x divide-border/30">
                <div className="flex items-center gap-3">
                  <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/50">Structure</div>
                  <div className="text-sm font-bold font-mono text-foreground flex items-center gap-2">
                    <span className="text-green-500">{gammaContext?.supportZone?.low ?? '—'}</span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground/30" />
                    <span className="text-red-500">{gammaContext?.resistanceZone?.high ?? '—'}</span>
                  </div>
                </div>
                
                <div className="flex items-center gap-3 pl-8">
                  <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/50">Exp Move</div>
                  <div className="text-sm font-bold font-mono text-foreground">
                    {expectedMoveData?.points ? `±${expectedMoveData.points.toFixed(0)} (${expectedMoveData.pct?.toFixed(2)}%)` : '—'}
                  </div>
                </div>

                <div className="flex items-center gap-3 pl-8">
                  <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/50">Vol Regime</div>
                  <div className={`text-xs font-black font-mono px-2 py-0.5 rounded border ${
                    volRegimeLabelData?.label === 'IV Crush' ? 'bg-red-500/10 border-red-500/30 text-red-500' :
                    volRegimeLabelData?.label === 'Quiet' ? 'bg-green-500/10 border-green-500/30 text-green-500' :
                    volRegimeLabelData?.label === 'Expanding' ? 'bg-yellow-500/10 border-yellow-500/30 text-yellow-500' :
                    'bg-muted/10 border-border/30 text-muted-foreground'
                  }`}>
                    {volRegimeLabelData?.label ?? 'NORMAL'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 text-primary animate-pulse">
                <Activity className="h-3 w-3" />
                <span className="text-[10px] font-bold uppercase tracking-widest">Market Pulse Live</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ═══ ALPHA INTELLIGENCE RIBBON ═══ */}
      {(alphaRibbon || alphaGap || alphaSqueeze || alphaFlow) && (
        <div className={`border-b relative overflow-hidden transition-all duration-500 ${
          alphaRibbon?.high_confidence_alert
            ? 'bg-yellow-500/10 border-yellow-500/30'
            : 'bg-card/50 backdrop-blur-sm'
        }`}>
          {alphaRibbon?.high_confidence_alert && (
            <div className="absolute inset-0 bg-yellow-500/5 animate-pulse pointer-events-none" />
          )}
          <div className="container mx-auto px-4 py-2.5">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-widest shrink-0">
                <Zap className="h-3.5 w-3.5 text-primary" />
                Alpha Pulse
              </div>
              <div className="flex items-center gap-3 flex-wrap flex-1 justify-center">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-background/70 border border-border/50 text-xs font-mono">
                  <Globe className="h-3.5 w-3.5 text-blue-400" />
                  <span className="text-muted-foreground">Gap:</span>
                  <span className={`font-bold ${alphaGap?.probabilities.gap_up && alphaGap.probabilities.gap_up > 50 ? 'text-green-400' : alphaGap?.probabilities.gap_down && alphaGap.probabilities.gap_down > 50 ? 'text-red-400' : 'text-muted-foreground'}`}>
                    {alphaRibbon?.gap ?? (alphaGap ? `${Math.max(alphaGap.probabilities.gap_up, alphaGap.probabilities.gap_down, alphaGap.probabilities.flat).toFixed(0)}% ${alphaGap.probabilities.gap_up > 50 ? '↑ UP' : alphaGap.probabilities.gap_down > 50 ? '↓ DOWN' : '→ FLAT'}` : '—')}
                  </span>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-background/70 border border-border/50 text-xs font-mono">
                  <Gauge className="h-3.5 w-3.5 text-orange-400" />
                  <span className="text-muted-foreground">Squeeze:</span>
                  <span className={`font-bold ${alphaSqueeze?.squeeze_regime === 'Danger' ? 'text-red-400' : alphaSqueeze?.squeeze_regime === 'Caution' ? 'text-yellow-400' : 'text-green-400'}`}>
                    {alphaRibbon?.squeeze ?? alphaSqueeze?.squeeze_regime ?? '—'}
                  </span>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-background/70 border border-border/50 text-xs font-mono">
                  <BarChart2 className="h-3.5 w-3.5 text-purple-400" />
                  <span className="text-muted-foreground">Flow:</span>
                  <span className={`font-bold ${alphaFlow?.ignition_detected ? 'text-yellow-400 animate-pulse' : alphaFlow?.flow_state === 'Diverging' ? 'text-blue-400' : 'text-muted-foreground'}`}>
                    {alphaRibbon?.flow ?? alphaFlow?.flow_state ?? 'Neutral'}
                  </span>
                </div>
              </div>
              {alphaRibbon?.high_confidence_alert && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-yellow-500/20 border border-yellow-500/40 text-xs font-bold text-yellow-400 animate-pulse shrink-0">
                  <AlertCircle className="h-3 w-3" />
                  {alphaRibbon.signals_aligned}/3 Signals
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════
           ACTIONABLE INTELLIGENCE CARDS
          ═══════════════════════════════════════════════════════ */}
      {buyerEdge && (
        <div className="border-b bg-muted/10">
          {/* ──── NEWS CATALYST TICKER ──── */}
          {newsIntelligence && newsIntelligence.events.length > 0 && (
            <div className="bg-primary/5 border-b border-primary/20 py-2 overflow-hidden whitespace-nowrap">
              <div className="flex animate-marquee gap-8 items-center">
                <span className="flex items-center gap-2 px-3 py-1 ml-4 rounded-full bg-primary/20 text-[10px] font-black uppercase tracking-tighter text-primary shrink-0">
                  <Zap className="h-3 w-3" /> News Catalyst
                </span>
                {newsIntelligence.events.map((event, idx) => (
                  <a key={idx} href={event.link} target="_blank" rel="noopener noreferrer" 
                     className="text-xs font-medium text-foreground hover:text-primary transition-colors pr-8">
                    {event.title}
                  </a>
                ))}
                {/* Duplicate for seamless infinite loop if content is short */}
                {newsIntelligence.events.length < 5 && newsIntelligence.events.map((event, idx) => (
                  <a key={`dup-${idx}`} href={event.link} target="_blank" rel="noopener noreferrer" 
                     className="text-xs font-medium text-foreground hover:text-primary transition-colors pr-8">
                    {event.title}
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="container mx-auto px-4 py-6">
            
            {/* ⚡ Trade Guidance Banner */}
            {tradeGuidance && (
              <div className="mb-6 p-4 rounded-xl border border-primary/30 bg-primary/5 shadow-inner flex items-start gap-4 animate-in fade-in duration-500">
                <div className="p-2 bg-primary/20 text-primary rounded-lg shrink-0 mt-0.5">
                  <Zap className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-widest text-primary mb-1">Synthesized Trade Guidance</div>
                  <div className="text-sm font-medium text-foreground leading-relaxed md:text-base md:leading-relaxed">
                    {tradeGuidance}
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 mb-4">
              <Target className="h-4 w-4 text-primary" />
              <span className="text-sm font-bold uppercase tracking-widest text-muted-foreground">Actionable Intelligence</span>
              <span className="text-xs text-muted-foreground/50 ml-2 font-mono">— mathematically derived, not decorative</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">

              {/* CARD 1: Bias Signal */}
              <div className={`relative rounded-2xl border backdrop-blur-xl p-5 flex flex-col gap-3 shadow-lg hover:shadow-xl transition-all group ${
                intradayBias?.direction === 'Bullish' ? 'bg-green-500/5 border-green-500/25 hover:border-green-500/50' :
                intradayBias?.direction === 'Bearish' ? 'bg-red-500/5 border-red-500/25 hover:border-red-500/50' :
                'bg-card/60 border-border/30 hover:border-border/60'
              }`}>
                <div className="flex items-center justify-between">
                  <div className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
                    intradayBias?.direction === 'Bullish' ? 'bg-green-500/15 text-green-400' :
                    intradayBias?.direction === 'Bearish' ? 'bg-red-500/15 text-red-400' : 'bg-muted/30 text-muted-foreground'
                  }`}>{intradayBias?.direction ?? 'Bias'}</div>
                  {mathTooltips?.intraday_bias && (
                    <button onClick={() => setActiveTooltip(activeTooltip === 'card-bias' ? null : 'card-bias')}
                      className="text-muted-foreground/40 hover:text-muted-foreground transition-colors">
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="space-y-2 flex-1">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">🔍 The Insight</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {intradayBias?.direction === 'Bullish'
                        ? `Price above gamma flip — ${intradayBias.signals_aligned}/${intradayBias.total_signals} signals confirm upward momentum`
                        : intradayBias?.direction === 'Bearish'
                        ? `Price below gamma flip — ${intradayBias?.signals_aligned ?? 0}/${intradayBias?.total_signals ?? 3} signals confirm downward pressure`
                        : 'Conflicting signals — market in indecision zone near gamma flip'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">📐 The Math</div>
                    <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                      {intradayBias?.formula ?? 'Bias = 0.45×VWAP + 0.35×EMA + 0.20×PCR'}
                      {intradayBias ? ` → Score: ${intradayBias.score > 0 ? '+' : ''}${intradayBias.score.toFixed(2)}` : ''}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚡ The Action</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {intradayBias?.direction === 'Bullish' ? 'Buy CE on dips to gamma flip; stagger entry over 2–3 candles' :
                       intradayBias?.direction === 'Bearish' ? 'Buy PE on bounces to gamma flip; avoid buying into spikes' :
                       'Wait for bias to resolve before initiating directional positions'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚠ The Risk</div>
                    <p className="text-xs text-orange-400/90 leading-relaxed">
                      {intradayBias?.direction === 'Bullish'
                        ? `Invalidated if price closes below gamma flip ${gammaContext?.pinZone ? `(${gammaContext.pinZone})` : ''}`
                        : intradayBias?.direction === 'Bearish'
                        ? `Invalidated if price reclaims gamma flip ${gammaContext?.pinZone ? `(${gammaContext.pinZone})` : ''}`
                        : 'High theta decay risk in neutral regime — prefer scalps over swings'}
                    </p>
                  </div>
                </div>
                {activeTooltip === 'card-bias' && (
                  <div className="absolute z-50 bottom-full left-0 mb-2 w-72 p-3 rounded-xl bg-popover border border-border shadow-2xl text-xs font-mono text-muted-foreground">
                    <p className="font-bold text-foreground mb-1">Why this bias?</p>
                    <p>{mathTooltips.intraday_bias}</p>
                    <button className="mt-2 text-[10px] text-primary" onClick={() => setActiveTooltip(null)}>Close</button>
                  </div>
                )}
              </div>

              {/* CARD 2: Gamma Structure */}
              <div className="relative rounded-2xl border border-purple-500/20 bg-purple-500/5 backdrop-blur-xl p-5 flex flex-col gap-3 shadow-lg hover:border-purple-500/40 hover:shadow-xl transition-all group">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-400">Gamma</div>
                  {mathTooltips?.structure_pillar && (
                    <button onClick={() => setActiveTooltip(activeTooltip === 'card-gamma' ? null : 'card-gamma')}
                      className="text-muted-foreground/40 hover:text-muted-foreground transition-colors">
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="space-y-2 flex-1">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">🔍 The Insight</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {gammaContext?.pinZone
                        ? `Gamma flip at ${gammaContext.pinZone} — ${buyerEdge.label === 'Strong' || buyerEdge.label === 'Favorable' ? 'dealers short gamma, amplifying moves' : 'dealers long gamma, dampening moves'}`
                        : 'Gamma structure data unavailable — use price action anchors'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">📐 The Math</div>
                    <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                      {gammaContext?.supportZone && gammaContext?.resistanceZone
                        ? `Support: ${gammaContext.supportZone.low}–${gammaContext.supportZone.high} | Resistance: ${gammaContext.resistanceZone.low}–${gammaContext.resistanceZone.high}`
                        : mathTooltips?.structure_pillar?.slice(0, 80) ?? 'Structure Score = GEX flip proximity × dealer positioning'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚡ The Action</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {buyerEdge.label === 'Strong' || buyerEdge.label === 'Favorable'
                        ? `Initiate near gamma flip ${gammaContext?.pinZone ?? ''} — negative GEX = convexity favors buyers`
                        : 'Stay defensive; gamma structure suppresses large moves today'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚠ The Risk</div>
                    <p className="text-xs text-orange-400/90 leading-relaxed">
                      {gammaContext?.accelerationZone
                        ? `Vol trigger above ${gammaContext.accelerationZone.above} or below ${gammaContext.accelerationZone.below} — gamma crush on reversal`
                        : 'Positive GEX means dealers will sell into rallies — avoid chasing breakouts'}
                    </p>
                  </div>
                </div>
                {activeTooltip === 'card-gamma' && (
                  <div className="absolute z-50 bottom-full left-0 mb-2 w-72 p-3 rounded-xl bg-popover border border-border shadow-2xl text-xs font-mono text-muted-foreground">
                    <p className="font-bold text-foreground mb-1">Why this gamma view?</p>
                    <p>{mathTooltips.structure_pillar}</p>
                    <button className="mt-2 text-[10px] text-primary" onClick={() => setActiveTooltip(null)}>Close</button>
                  </div>
                )}
              </div>

              {/* CARD 3: Volatility */}
              <div className="relative rounded-2xl border border-orange-500/20 bg-orange-500/5 backdrop-blur-xl p-5 flex flex-col gap-3 shadow-lg hover:border-orange-500/40 hover:shadow-xl transition-all group">
                <div className="flex items-center justify-between">
                  <div className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
                    volRegimeLabelData?.label === 'IV Crush' ? 'bg-red-500/15 text-red-400' :
                    volRegimeLabelData?.label === 'Quiet' ? 'bg-green-500/15 text-green-400' :
                    volRegimeLabelData?.label === 'Expanding' ? 'bg-yellow-500/15 text-yellow-400' :
                    'bg-orange-500/15 text-orange-400'
                  }`}>{volRegimeLabelData?.label ?? 'Volatility'}</div>
                  {mathTooltips?.vol_regime && (
                    <button onClick={() => setActiveTooltip(activeTooltip === 'card-vol' ? null : 'card-vol')}
                      className="text-muted-foreground/40 hover:text-muted-foreground transition-colors">
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="space-y-2 flex-1">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">🔍 The Insight</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {volRegimeLabelData?.iv && volRegimeLabelData?.hv20
                        ? `IV (${volRegimeLabelData.iv}%) vs HV20 (${volRegimeLabelData.hv20}%) — options are ${volRegimeLabelData.label === 'IV Crush' ? 'overpriced' : volRegimeLabelData.label === 'Quiet' ? 'cheap' : 'fairly valued'}`
                        : `Regime: ${volRegimeLabelData?.label ?? 'Normal'} — ${volRegimeLabelData?.label === 'IV Crush' ? 'premium sellers have edge' : 'buyer conditions vary'}`}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">📐 The Math</div>
                    <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                      {volRegimeLabelData?.formula ?? 'Vol Regime = IV / HV20 ratio | IV Crush: >1.2× | Expanding: 0.9–1.2×'}
                      {expectedMoveData?.formula_used ? ` | ${expectedMoveData.formula_used}` : ''}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚡ The Action</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {volRegimeLabelData?.label === 'IV Crush' ? 'Avoid buying options — sell spreads or use debit spreads to reduce premium risk' :
                       volRegimeLabelData?.label === 'Quiet' ? 'Ideal for buying ATM options — cheap premiums with high breakout potential' :
                       volRegimeLabelData?.label === 'Expanding' ? 'Buy options quickly before IV rise inflates premium cost' :
                       'Standard sizing — neither premium advantage nor disadvantage today'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚠ The Risk</div>
                    <p className="text-xs text-orange-400/90 leading-relaxed">
                      {volRegimeLabelData?.label === 'IV Crush' ? 'High theta decay; entry should be scalp-only, exit same session' :
                       volRegimeLabelData?.label === 'Expanding' ? `EM: ±${expectedMoveData?.points?.toFixed(0) ?? '?'} pts — position size for this move, not larger` :
                       `DTE ${expectedMoveData?.dte ?? '?'} days — time decay accelerates in final 3 days`}
                    </p>
                  </div>
                </div>
                {activeTooltip === 'card-vol' && (
                  <div className="absolute z-50 bottom-full left-0 mb-2 w-72 p-3 rounded-xl bg-popover border border-border shadow-2xl text-xs font-mono text-muted-foreground">
                    <p className="font-bold text-foreground mb-1">Why this vol view?</p>
                    <p>{mathTooltips.vol_regime}</p>
                    <button className="mt-2 text-[10px] text-primary" onClick={() => setActiveTooltip(null)}>Close</button>
                  </div>
                )}
              </div>

              {/* CARD 4: Flow Intelligence */}
              <div className="relative rounded-2xl border border-blue-500/20 bg-blue-500/5 backdrop-blur-xl p-5 flex flex-col gap-3 shadow-lg hover:border-blue-500/40 hover:shadow-xl transition-all group">
                <div className="flex items-center justify-between">
                  <div className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
                    alphaFlow?.ignition_detected ? 'bg-yellow-500/15 text-yellow-400' :
                    alphaFlow?.flow_state === 'Diverging' ? 'bg-blue-500/15 text-blue-400' :
                    'bg-blue-500/15 text-blue-400'
                  }`}>{alphaFlow?.flow_state ?? 'Flow'}</div>
                  {mathTooltips?.flow_pillar && (
                    <button onClick={() => setActiveTooltip(activeTooltip === 'card-flow' ? null : 'card-flow')}
                      className="text-muted-foreground/40 hover:text-muted-foreground transition-colors">
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="space-y-2 flex-1">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">🔍 The Insight</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {alphaFlow?.ignition_detected
                        ? `Breakout imminent — CVD ignition signal detected ${alphaFlow.ignition_direction ? `to the ${alphaFlow.ignition_direction}` : ''}`
                        : alphaFlow?.flow_state === 'Absorption'
                        ? `Order absorption at ${alphaFlow.absorption_level ?? 'key level'} — large players accumulating`
                        : alphaFlow?.cvd_trend
                        ? `CVD trend: ${alphaFlow.cvd_trend} — ${alphaFlow.flow_state} market structure`
                        : `PCR OI ${buyerEdge.positives.length > 0 ? 'rising' : 'falling'} — ${buyerEdge.positives.length > 0 ? 'support building' : 'call writers dominating'}`}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">📐 The Math</div>
                    <p className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                      {alphaFlow
                        ? `CVD Δ: ${alphaFlow.cvd_delta > 0 ? '+' : ''}${alphaFlow.cvd_delta.toFixed(1)}% | ${alphaFlow.cvd_trend} trend`
                        : mathTooltips?.flow_pillar?.slice(0, 80) ?? 'Flow Score = PCR OI mapping → PCR>1.3 bullish, PCR<0.7 bearish'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚡ The Action</div>
                    <p className="text-xs font-medium text-foreground leading-relaxed">
                      {alphaFlow?.ignition_detected
                        ? `Enter ${alphaFlow.ignition_direction === 'UP' ? 'CE' : 'PE'} immediately on next candle close above absorption`
                        : alphaFlow?.flow_state === 'Absorption'
                        ? 'Wait for absorption to resolve; enter on breakout from the absorption zone'
                        : alphaFlow?.cvd_trend === 'Bullish'
                        ? 'Buy CE on pullbacks; CVD confirms buyers in control'
                        : 'Neutral flow — match position to bias card direction, reduce size'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 mb-0.5">⚠ The Risk</div>
                    <p className="text-xs text-orange-400/90 leading-relaxed">
                      {alphaFlow?.ignition_detected
                        ? 'False ignition risk — confirm with 2 consecutive closes; stop below absorption level'
                        : alphaFlow?.absorption_level
                        ? `Absorption at ${alphaFlow.absorption_level} — breach invalidates the setup`
                        : 'Low CVD data confidence; treat flow signal as secondary to bias card'}
                    </p>
                  </div>
                </div>
                {activeTooltip === 'card-flow' && (
                  <div className="absolute z-50 bottom-full left-0 mb-2 w-72 p-3 rounded-xl bg-popover border border-border shadow-2xl text-xs font-mono text-muted-foreground">
                    <p className="font-bold text-foreground mb-1">Why this flow view?</p>
                    <p>{mathTooltips.flow_pillar}</p>
                    <button className="mt-2 text-[10px] text-primary" onClick={() => setActiveTooltip(null)}>Close</button>
                  </div>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Intelligence Dashboard */}
      <main className="flex-1 container mx-auto px-4 py-8 relative">
        {/* Background ambient light for dashboard */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-full max-w-3xl h-[500px] bg-primary/5 rounded-full blur-[150px] pointer-events-none"></div>

        {loading ? (
          <div className="text-center py-20 relative z-10">
            <div className="inline-block relative">
              <div className="absolute inset-0 border-4 border-primary/20 rounded-full"></div>
              <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent shadow-[0_0_15px_rgba(var(--primary),0.5)]"></div>
            </div>
            <p className="mt-6 text-lg text-muted-foreground font-medium animate-pulse">Synthesizing market intelligence...</p>
          </div>
        ) : (
          <div className="grid gap-6 max-w-7xl mx-auto relative z-10">

            {/* ══════════════════════════════════════════════════════════════
                ALPHA MODULE ROW — Gap + Squeeze + Flow in one row
                ═══════════════════════════════════════════════════════════════ */}
            {(alphaGap || alphaSqueeze || alphaFlow) && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

                {/* ── MODULE 1: GAP INTELLIGENCE ENGINE ── */}
                <Card className={`relative overflow-hidden border border-white/10 bg-card/60 backdrop-blur-xl shadow-xl transition-all duration-300 hover:shadow-blue-500/10 ${alphaGap?.overnight_score && alphaGap.overnight_score > 30 ? 'shadow-green-500/10' : alphaGap?.overnight_score && alphaGap.overnight_score < -30 ? 'shadow-red-500/10' : ''}`}>
                  <div className={`absolute inset-x-0 top-0 h-1 ${alphaGap?.overnight_score && alphaGap.overnight_score > 0 ? 'bg-gradient-to-r from-green-600 to-emerald-400' : 'bg-gradient-to-r from-red-600 to-rose-400'}`} />
                  <CardHeader className="pt-5 pb-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="p-2 rounded-xl bg-blue-500/10 ring-1 ring-blue-500/20">
                          <Globe className="h-4 w-4 text-blue-400" />
                        </div>
                        <div>
                          <CardTitle className="text-sm font-bold">Gap Predictor</CardTitle>
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-mono">Overnight Intelligence</p>
                        </div>
                      </div>
                      <button
                        onClick={() => setGapExpanded(v => !v)}
                        className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {gapExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        {gapExpanded ? 'Less' : 'Deep Dive'}
                      </button>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-4">
                    {alphaGap ? (
                      <>
                        {/* Overnight Score bipolar display */}
                        <div className="flex items-center justify-center py-2">
                          <div className="relative w-full max-w-[200px]">
                            {/* Track bar */}
                            <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-red-500/30 via-muted/50 to-green-500/30 relative">
                              {/* Needle */}
                              <div
                                className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-background shadow-lg transition-all duration-700"
                                style={{
                                  left: `calc(${((alphaGap.overnight_score + 100) / 200) * 100}% - 7px)`,
                                  backgroundColor: alphaGap.overnight_score > 20 ? '#22c55e' : alphaGap.overnight_score < -20 ? '#ef4444' : '#f59e0b'
                                }}
                              />
                            </div>
                            <div className="flex justify-between mt-1 text-[9px] text-muted-foreground font-mono">
                              <span>-100</span>
                              <span className={`font-bold text-xs ${alphaGap.overnight_score > 0 ? 'text-green-400' : 'text-red-400'}`}>
                                {alphaGap.overnight_score > 0 ? '+' : ''}{alphaGap.overnight_score}
                              </span>
                              <span>+100</span>
                            </div>
                          </div>
                        </div>

                        {/* Sentiment + probability pills */}
                        <div className="text-center">
                          <span className={`text-sm font-bold ${alphaGap.overnight_score > 20 ? 'text-green-400' : alphaGap.overnight_score < -20 ? 'text-red-400' : 'text-yellow-400'}`}>
                            {alphaGap.sentiment}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { label: '↑ Gap Up', value: alphaGap.probabilities.gap_up, color: 'text-green-400', bg: 'bg-green-500/10' },
                            { label: '→ Flat', value: alphaGap.probabilities.flat, color: 'text-muted-foreground', bg: 'bg-muted/10' },
                            { label: '↓ Gap Dn', value: alphaGap.probabilities.gap_down, color: 'text-red-400', bg: 'bg-red-500/10' },
                          ].map((item) => (
                            <div key={item.label} className={`${item.bg} rounded-xl p-2 text-center border border-white/5`}>
                              <div className={`text-lg font-black tabular-nums ${item.color}`}>{item.value.toFixed(0)}%</div>
                              <div className="text-[9px] text-muted-foreground font-mono whitespace-nowrap">{item.label}</div>
                            </div>
                          ))}
                        </div>

                        {/* Deep Dive — global index factors */}
                        {gapExpanded && alphaGap.factors && (
                          <div className="space-y-2 pt-2 border-t border-border/30">
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Contributing Factors</p>
                            {Object.values(alphaGap.factors).map((factor) => (
                              <div key={factor.label} className="flex items-center justify-between text-xs">
                                <span className="text-muted-foreground">{factor.label}</span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-medium">{factor.value > 0 ? '+' : ''}{factor.value}{factor.unit}</span>
                                  <span className={`font-mono text-[10px] ${factor.contribution > 0 ? 'text-green-400' : 'text-red-400'}`}>
                                    {factor.contribution > 0 ? '+' : ''}{factor.contribution}
                                  </span>
                                </div>
                              </div>
                            ))}
                            <p className="text-[9px] text-muted-foreground/50 pt-1">Source: {alphaGap.data_source}</p>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="py-6 text-center text-muted-foreground text-sm">Loading gap data...</div>
                    )}
                    <p className="text-[9px] text-muted-foreground/40 text-center italic">Not investment advice. Probabilistic estimates only.</p>
                  </CardContent>
                </Card>

                {/* ── MODULE 2: GAMMA SQUEEZE MONITOR ── */}
                <Card className={`relative overflow-hidden border bg-card/60 backdrop-blur-xl shadow-xl transition-all duration-300 ${
                  alphaSqueeze?.squeeze_active
                    ? 'border-red-500/50 shadow-red-500/20 [animation:pulse-border_1.5s_ease-in-out_infinite]'
                    : alphaSqueeze?.squeeze_regime === 'Caution'
                    ? 'border-yellow-500/30 border-white/10'
                    : 'border-white/10'
                }`}
                style={alphaSqueeze?.squeeze_active ? {
                  animation: 'squeeze-pulse 1.8s ease-in-out infinite'
                } : {}}>
                  <style>{`
                    @keyframes squeeze-pulse {
                      0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.15), 0 0 20px rgba(239,68,68,0.1); }
                      50% { box-shadow: 0 0 0 6px rgba(239,68,68,0.05), 0 0 40px rgba(239,68,68,0.2); }
                    }
                  `}</style>
                  <div className={`absolute inset-x-0 top-0 h-1 ${
                    alphaSqueeze?.squeeze_regime === 'Danger' ? 'bg-gradient-to-r from-red-600 to-rose-400' :
                    alphaSqueeze?.squeeze_regime === 'Caution' ? 'bg-gradient-to-r from-yellow-600 to-amber-400' :
                    'bg-gradient-to-r from-green-600 to-emerald-400'
                  }`} />
                  <CardHeader className="pt-5 pb-2">
                    <div className="flex items-center gap-2">
                      <div className={`p-2 rounded-xl ring-1 ${
                        alphaSqueeze?.squeeze_regime === 'Danger' ? 'bg-red-500/10 ring-red-500/20' :
                        alphaSqueeze?.squeeze_regime === 'Caution' ? 'bg-yellow-500/10 ring-yellow-500/20' :
                        'bg-green-500/10 ring-green-500/20'
                      }`}>
                        <Gauge className={`h-4 w-4 ${
                          alphaSqueeze?.squeeze_regime === 'Danger' ? 'text-red-400' :
                          alphaSqueeze?.squeeze_regime === 'Caution' ? 'text-yellow-400' : 'text-green-400'
                        }`} />
                      </div>
                      <div>
                        <CardTitle className="text-sm font-bold">Squeeze Monitor</CardTitle>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-mono">Gamma Acceleration</p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-3">
                    {alphaSqueeze ? (
                      <>
                        {/* Speedometer gauge using conic-gradient */}
                        <div className="flex flex-col items-center gap-2">
                          <div className="relative w-32 h-20 overflow-hidden">
                            <div
                              className="absolute bottom-0 left-1/2 -translate-x-1/2 w-32 h-32 rounded-full"
                              style={{
                                background: `conic-gradient(from 180deg,
                                  #22c55e 0deg ${72 * 0.4}deg,
                                  #f59e0b ${72 * 0.4}deg ${72 * 0.7}deg,
                                  #ef4444 ${72 * 0.7}deg 72deg,
                                  transparent 72deg 360deg
                                )`,
                                maskImage: 'radial-gradient(transparent 60%, black 61%, black 100%)',
                                WebkitMaskImage: 'radial-gradient(transparent 60%, black 61%, black 100%)',
                              }}
                            />
                            {/* Needle */}
                            <div
                              className="absolute bottom-0 left-1/2 w-0.5 h-12 bg-foreground origin-bottom transition-transform duration-700 shadow-sm"
                              style={{
                                transformOrigin: '50% 100%',
                                transform: `translateX(-50%) rotate(${-90 + (alphaSqueeze.squeeze_probability / 100) * 180}deg)`
                              }}
                            />
                            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-foreground border-2 border-background" />
                          </div>
                          <div className="text-center">
                            <div className={`text-3xl font-black tabular-nums ${
                              alphaSqueeze.squeeze_regime === 'Danger' ? 'text-red-400 drop-shadow-[0_0_8px_rgba(239,68,68,0.5)]' :
                              alphaSqueeze.squeeze_regime === 'Caution' ? 'text-yellow-400 drop-shadow-[0_0_8px_rgba(234,179,8,0.5)]' :
                              'text-green-400'
                            }`}>{alphaSqueeze.squeeze_probability.toFixed(0)}%</div>
                            <div className={`text-xs font-bold uppercase tracking-wider ${
                              alphaSqueeze.squeeze_regime === 'Danger' ? 'text-red-400' :
                              alphaSqueeze.squeeze_regime === 'Caution' ? 'text-yellow-400' : 'text-green-400'
                            }`}>{alphaSqueeze.squeeze_regime}</div>
                          </div>
                        </div>

                        {/* Active squeeze alert */}
                        {alphaSqueeze.squeeze_active && (
                          <div className="flex items-center gap-2 p-2 rounded-lg bg-red-500/10 border border-red-500/30">
                            <AlertCircle className="h-3.5 w-3.5 text-red-400 shrink-0 animate-pulse" />
                            <span className="text-xs font-bold text-red-400">SQUEEZE ALERT — Enter with caution</span>
                          </div>
                        )}

                        {/* Zone info */}
                        {alphaSqueeze.danger_zone_range && (
                          <div className="flex items-center justify-between text-xs bg-background/40 rounded-lg px-3 py-2 border border-border/30">
                            <span className="text-muted-foreground">Danger Zone</span>
                            <span className="font-mono font-bold text-red-400">
                              {alphaSqueeze.danger_zone_range.low} – {alphaSqueeze.danger_zone_range.high}
                            </span>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs bg-background/40 rounded-lg px-3 py-2 border border-border/30">
                          <span className="text-muted-foreground">Net GEX</span>
                          <span className={`font-mono font-bold ${alphaSqueeze.total_net_gex < 0 ? 'text-red-400' : 'text-green-400'}`}>
                            {alphaSqueeze.total_net_gex > 0 ? '+' : ''}{(alphaSqueeze.total_net_gex / 1e6).toFixed(1)}M
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="py-6 text-center text-muted-foreground text-sm">Loading squeeze data...</div>
                    )}
                    <p className="text-[9px] text-muted-foreground/40 text-center italic">Not investment advice. GEX signals only.</p>
                  </CardContent>
                </Card>

                {/* ── MODULE 3: FLOW VELOCITY / BREAKOUT ENGINE ── */}
                <Card className={`relative overflow-hidden border border-white/10 bg-card/60 backdrop-blur-xl shadow-xl transition-all duration-300 ${
                  alphaFlow?.ignition_detected ? 'border-yellow-500/40 shadow-yellow-500/10' : ''
                }`}>
                  <div className={`absolute inset-x-0 top-0 h-1 ${
                    alphaFlow?.ignition_detected ? 'bg-gradient-to-r from-yellow-500 to-orange-400' :
                    alphaFlow?.flow_state === 'Diverging' ? 'bg-gradient-to-r from-blue-600 to-indigo-400' :
                    'bg-gradient-to-r from-muted/50 to-muted/30'
                  }`} />
                  <CardHeader className="pt-5 pb-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-xl ring-1 ${alphaFlow?.ignition_detected ? 'bg-yellow-500/10 ring-yellow-500/20' : 'bg-purple-500/10 ring-purple-500/20'}`}>
                          <BarChart2 className={`h-4 w-4 ${alphaFlow?.ignition_detected ? 'text-yellow-400' : 'text-purple-400'}`} />
                        </div>
                        <div>
                          <CardTitle className="text-sm font-bold">Flow Velocity</CardTitle>
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-mono">CVD Breakout Engine</p>
                        </div>
                      </div>
                      <button
                        onClick={() => setFlowExpanded(v => !v)}
                        className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {flowExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        {flowExpanded ? 'Less' : 'Chart'}
                      </button>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-3">
                    {alphaFlow ? (
                      <>
                        {/* Flow State pill */}
                        <div className="flex items-center justify-between">
                          <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border ${
                            alphaFlow.ignition_detected
                              ? 'bg-yellow-500/15 border-yellow-500/40 text-yellow-400'
                              : alphaFlow.flow_state === 'Diverging'
                              ? 'bg-blue-500/15 border-blue-500/40 text-blue-400'
                              : alphaFlow.flow_state === 'Absorption'
                              ? 'bg-orange-500/15 border-orange-500/40 text-orange-400'
                              : 'bg-muted/30 border-border/30 text-muted-foreground'
                          }`}>
                            {alphaFlow.ignition_detected && <Flame className="h-3 w-3 animate-pulse" />}
                            {alphaFlow.flow_state}
                          </div>
                          <div className={`text-xs font-bold font-mono ${
                            alphaFlow.cvd_trend === 'Bullish' ? 'text-green-400' :
                            alphaFlow.cvd_trend === 'Bearish' ? 'text-red-400' : 'text-muted-foreground'
                          }`}>
                            {alphaFlow.cvd_trend}
                          </div>
                        </div>

                        {/* Ignition alert */}
                        {alphaFlow.ignition_detected && (
                          <div className="flex items-center gap-2 p-2 rounded-lg bg-yellow-500/10 border border-yellow-500/30">
                            <Zap className="h-3.5 w-3.5 text-yellow-400 shrink-0 animate-pulse" />
                            <span className="text-xs font-bold text-yellow-400">
                              BREAKOUT IMMINENT — {alphaFlow.ignition_direction} @ {alphaFlow.absorption_level}
                            </span>
                          </div>
                        )}

                        {/* Key metrics */}
                        <div className="grid grid-cols-2 gap-2">
                          <div className="bg-background/40 rounded-lg px-3 py-2 border border-border/30">
                            <p className="text-[10px] text-muted-foreground">Pin Level</p>
                            <p className="text-sm font-bold font-mono">{alphaFlow.absorption_level ?? 'N/A'}</p>
                          </div>
                          <div className="bg-background/40 rounded-lg px-3 py-2 border border-border/30">
                            <p className="text-[10px] text-muted-foreground">CVD Δ</p>
                            <p className={`text-sm font-bold font-mono ${alphaFlow.cvd_delta > 0 ? 'text-green-400' : 'text-red-400'}`}>
                              {alphaFlow.cvd_delta > 0 ? '+' : ''}{alphaFlow.cvd_delta.toFixed(1)}%
                            </p>
                          </div>
                        </div>

                        {/* CVD Mini Chart — expanded */}
                        {flowExpanded && alphaFlow.cvd_series.length > 0 && (
                          <div className="pt-2 border-t border-border/30">
                            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-2">CVD Trend (last {alphaFlow.cvd_series.length} bars)</p>
                            <div className="relative h-20 w-full">
                              <svg viewBox={`0 0 ${alphaFlow.cvd_series.length} 40`} className="w-full h-full" preserveAspectRatio="none">
                                {/* Zero line */}
                                <line x1="0" y1="20" x2={alphaFlow.cvd_series.length} y2="20" stroke="currentColor" strokeWidth="0.3" className="text-border" />
                                {/* CVD area */}
                                <polyline
                                  points={alphaFlow.cvd_series.map((p, i) => {
                                    const vals = alphaFlow.cvd_series.map(x => x.cvd)
                                    const min = Math.min(...vals), max = Math.max(...vals)
                                    const range = max - min || 1
                                    const y = 38 - ((p.cvd - min) / range) * 36
                                    return `${i},${y}`
                                  }).join(' ')}
                                  fill="none"
                                  stroke="#a855f7"
                                  strokeWidth="1"
                                />
                                {/* Ignition dots */}
                                {alphaFlow.cvd_series.map((p, i) => {
                                  if (!p.ignition) return null
                                  const vals = alphaFlow.cvd_series.map(x => x.cvd)
                                  const min = Math.min(...vals), max = Math.max(...vals)
                                  const range = max - min || 1
                                  const y = 38 - ((p.cvd - min) / range) * 36
                                  return <circle key={i} cx={i} cy={y} r="1.2" fill="#f59e0b" />
                                })}
                              </svg>
                            </div>
                            <p className="text-[9px] text-muted-foreground/50 mt-1">● Yellow dots = Ignition Points (absorption → breakout)</p>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="py-6 text-center text-muted-foreground text-sm">Loading flow data...</div>
                    )}
                    <p className="text-[9px] text-muted-foreground/40 text-center italic">Not investment advice. CVD signals only.</p>
                  </CardContent>
                </Card>

              </div>
            )}

            {/* 🎯 QUANT PICK OF THE DAY */}
            {quantRecommendation?.available && (
              <div className="mt-6 mb-2">
                <Card className={`relative overflow-hidden border-2 bg-gradient-to-br from-card to-background shadow-2xl transition-all duration-500 hover:shadow-primary/20 ${
                  quantRecommendation.direction === 'Bullish' ? 'border-green-500/30' : 'border-red-500/30'
                }`}>
                  <div className={`absolute top-0 right-0 px-6 py-2 rounded-bl-3xl text-[10px] font-black uppercase tracking-widest ${
                    quantRecommendation.direction === 'Bullish' ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'
                  }`}>
                    Quant High-Confidence Pick
                  </div>
                  
                  <div className="flex flex-col lg:flex-row">
                    {/* Trade Detail */}
                    <div className="p-6 lg:border-r border-border/30 flex-1">
                      <div className="flex items-center gap-3 mb-4">
                        <div className={`p-3 rounded-2xl shadow-lg ${
                          quantRecommendation.direction === 'Bullish' ? 'bg-green-500 text-white shadow-green-500/20' : 'bg-red-500 text-white shadow-red-500/20'
                        }`}>
                          <Zap className="h-6 w-6" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Recommended Trade</div>
                          <div className="text-3xl font-black tracking-tighter font-mono">{quantRecommendation.trade}</div>
                        </div>
                      </div>
                      
                      <div className="grid grid-cols-3 gap-4 mb-6">
                        <div className="p-4 rounded-2xl bg-muted/30 border border-border/20 text-center">
                          <div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Entry</div>
                          <div className="text-xl font-bold font-mono">{quantRecommendation.levels?.entry}</div>
                          <div className="text-[8px] text-muted-foreground mt-1 truncate">{quantRecommendation.levels?.entry_type}</div>
                        </div>
                        <div className="p-4 rounded-2xl bg-primary/10 border border-primary/20 text-center ring-1 ring-primary/30">
                          <div className="text-[10px] font-bold text-primary uppercase mb-1">Target</div>
                          <div className="text-xl font-black text-primary font-mono">{quantRecommendation.levels?.target}</div>
                          <div className="text-[8px] text-primary/70 mt-1">EM: +{quantRecommendation.levels?.expected_move_pts}</div>
                        </div>
                        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-center">
                          <div className="text-[10px] font-bold text-red-500 uppercase mb-1">Stop Loss</div>
                          <div className="text-xl font-bold text-red-500 font-mono">{quantRecommendation.levels?.stop_loss}</div>
                          <div className="text-[8px] text-red-500/70 mt-1">Fixed Risk</div>
                        </div>
                      </div>
                      
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-muted-foreground uppercase flex items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                          Justification
                        </div>
                        <p className="text-sm font-medium leading-relaxed italic text-foreground/80">
                          "{quantRecommendation.justification}"
                        </p>
                      </div>
                    </div>

                    {/* Logic & Confidence (Visual) */}
                    <div className="p-6 lg:w-80 bg-muted/10 flex flex-col justify-between items-center text-center">
                      <div className="w-full space-y-6">
                        <div>
                          <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-4 font-mono">Statistical Confidence</div>
                          <div className="relative w-28 h-28 mx-auto flex items-center justify-center">
                            <svg className="w-full h-full transform -rotate-90">
                              <circle
                                cx="56"
                                cy="56"
                                r="48"
                                fill="transparent"
                                stroke="currentColor"
                                strokeWidth="8"
                                className="text-muted/20"
                              />
                              <circle
                                cx="56"
                                cy="56"
                                r="48"
                                fill="transparent"
                                stroke="currentColor"
                                strokeWidth="8"
                                strokeDasharray={301.6}
                                strokeDashoffset={301.6 - (301.6 * (quantRecommendation.confidence ?? 0)) / 100}
                                strokeLinecap="round"
                                className={quantRecommendation.direction === 'Bullish' ? 'text-green-500' : 'text-red-500'}
                                style={{ transition: 'stroke-dashoffset 1.5s ease-in-out' }}
                              />
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center">
                              <span className="text-3xl font-black font-mono">{quantRecommendation.confidence}%</span>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2 w-full">
                          <div className="flex justify-between text-[10px] uppercase font-bold text-muted-foreground">
                            <span>Vol Regime</span>
                            <span className="text-foreground">{quantRecommendation.vol_status}</span>
                          </div>
                          <div className="h-1.5 bg-muted/50 rounded-full overflow-hidden">
                            <div className={`h-full bg-primary w-full shadow-[0_0_10px_rgba(var(--primary),0.5)]`} />
                          </div>
                        </div>
                      </div>

                      <div className="mt-8 text-[9px] text-muted-foreground leading-tight italic">
                        Quantitative model output based on ATM Greeks, Gamma structure, and Bias alignment. Not financial advice.
                      </div>
                    </div>
                  </div>
                </Card>
              </div>
            )}

            {/* ABOVE THE FOLD: Buyer Edge Score */}
            {buyerEdge && (
              <Card className={`overflow-hidden relative border border-white/10 shadow-2xl backdrop-blur-xl bg-card/60 transition-all duration-500 hover:shadow-primary/10 hover:shadow-2xl`}>
                <div className={`absolute inset-x-0 top-0 h-1.5 w-full ${buyerEdge.score !== null ? (buyerEdge.score >= 60 ? 'bg-gradient-to-r from-green-500 via-emerald-400 to-green-500' : buyerEdge.score >= 40 ? 'bg-gradient-to-r from-yellow-500 via-orange-400 to-yellow-500' : 'bg-gradient-to-r from-red-500 via-rose-400 to-red-500') : 'bg-muted'} shadow-[0_0_20px_rgba(var(--primary),0.5)]`} />
                
                <CardHeader className="pb-4 pt-8">
                  <div className="flex flex-col md:flex-row items-center justify-between gap-8">
                    <div className="text-center md:text-left flex-1 space-y-2">
                      <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-primary/10 text-primary mb-2 ring-1 ring-primary/20 shadow-[0_0_15px_rgba(var(--primary),0.1)]">
                        <Target className="h-7 w-7" />
                      </div>
                      <CardTitle className="text-3xl font-black tracking-tight text-foreground">
                        Overall Buyer Edge
                      </CardTitle>
                      <CardDescription className="flex items-center gap-2 justify-center md:justify-start text-base">
                        <Activity className="h-4 w-4 text-primary animate-pulse" />
                        <span className="font-medium text-foreground/80">{buyerEdge.dataCompleteness}</span>
                        {buyerEdge.dataSource && (
                          <Badge variant="outline" className="ml-2 font-mono text-[10px] uppercase tracking-wider bg-background/50 backdrop-blur border-border/50">
                            {buyerEdge.dataSource === 'live' ? '🟢 Live Stream' : 
                              buyerEdge.dataSource === 'derived' ? '🟡 Base Strat' : '⚪ Offline'}
                          </Badge>
                        )}
                      </CardDescription>
                    </div>
                    
                    {/* The "Gauge" */}
                    <div className="relative flex flex-col items-center justify-center p-8 bg-background/50 backdrop-blur-md rounded-3xl border border-white/5 min-w-[240px] shadow-inner">
                      <div className={`text-7xl md:text-8xl font-black tabular-nums tracking-tighter drop-shadow-2xl ${buyerEdge.score !== null ? getScoreColor(buyerEdge.score) : 'text-muted-foreground'}`}>
                        {buyerEdge.score !== null ? buyerEdge.score : '—'}
                      </div>
                      <Badge 
                        className={`mt-6 px-6 py-2 text-sm font-black uppercase tracking-widest rounded-full ${
                          buyerEdge.label === 'Strong' ? 'bg-green-500 hover:bg-green-600 text-white shadow-[0_0_20px_rgba(34,197,94,0.4)]' :
                          buyerEdge.label === 'Favorable' ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-[0_0_20px_rgba(16,185,129,0.3)]' :
                          buyerEdge.label === 'Neutral' ? 'bg-yellow-500 hover:bg-yellow-600 text-black shadow-[0_0_20px_rgba(234,179,8,0.3)]' :
                          buyerEdge.label === 'Cautious' ? 'bg-orange-500 hover:bg-orange-600 text-white shadow-[0_0_20px_rgba(249,115,22,0.3)]' :
                          buyerEdge.label === 'Poor' ? 'bg-red-500 hover:bg-red-600 text-white shadow-[0_0_20px_rgba(239,68,68,0.4)]' :
                          'bg-muted text-muted-foreground'
                        }`}
                      >
                        {buyerEdge.label}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="pt-2 pb-8">
                  <div className="space-y-8">
                    {/* Verdict */}
                    <div className="p-6 rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-background/40 to-background/40 backdrop-blur shadow-[inset_0_0_20px_rgba(var(--primary),0.05)] relative overflow-hidden">
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary"></div>
                      <p className="text-xl md:text-2xl font-medium leading-relaxed text-foreground">
                        {buyerEdge.verdict}
                      </p>
                    </div>

                    <div className="grid md:grid-cols-2 gap-6">
                      {/* Positive Contributors */}
                      <div className="space-y-4">
                        <h4 className="text-sm font-black uppercase tracking-widest text-green-500 flex items-center gap-2 border-b border-green-500/20 pb-2">
                          <TrendingUp className="h-5 w-5" /> Tailwind Factors
                        </h4>
                        <div className="space-y-3">
                          {buyerEdge.positives.length > 0 ? buyerEdge.positives.map((p, i) => (
                            <div key={i} className="group flex items-start gap-4 p-4 bg-green-500/5 hover:bg-green-500/10 transition-colors rounded-2xl border border-green-500/20">
                              <div className="p-2 rounded-xl bg-green-500/20 mt-1 shadow-[0_0_10px_rgba(34,197,94,0.2)]">
                                <CheckCircle2 className="h-5 w-5 text-green-500" />
                              </div>
                              <div className="flex-1">
                                <div className="text-base font-bold text-green-600 dark:text-green-400 flex items-center justify-between">
                                  {p.factor} <span className="text-xs font-mono bg-green-500/20 px-2 py-1 rounded-md text-green-700 dark:text-green-300">+{p.impact}</span>
                                </div>
                                <div className="text-foreground/70 text-sm mt-1">{p.reason}</div>
                              </div>
                            </div>
                          )) : (
                            <div className="text-sm text-muted-foreground italic p-4 bg-background/50 rounded-2xl border border-white/5">No significant tailwinds detected.</div>
                          )}
                        </div>
                      </div>

                      {/* Negative Contributors */}
                      <div className="space-y-4">
                        <h4 className="text-sm font-black uppercase tracking-widest text-red-500 flex items-center gap-2 border-b border-red-500/20 pb-2">
                          <TrendingDown className="h-5 w-5" /> Headwind Factors
                        </h4>
                        <div className="space-y-3">
                          {buyerEdge.negatives.length > 0 ? buyerEdge.negatives.map((n, i) => (
                            <div key={i} className="group flex items-start gap-4 p-4 bg-red-500/5 hover:bg-red-500/10 transition-colors rounded-2xl border border-red-500/20">
                              <div className="p-2 rounded-xl bg-red-500/20 mt-1 shadow-[0_0_10px_rgba(239,68,68,0.2)]">
                                <AlertCircle className="h-5 w-5 text-red-500" />
                              </div>
                              <div className="flex-1">
                                <div className="text-base font-bold text-red-600 dark:text-red-400 flex items-center justify-between">
                                  {n.factor} <span className="text-xs font-mono bg-red-500/20 px-2 py-1 rounded-md text-red-700 dark:text-red-300">-{n.impact}</span>
                                </div>
                                <div className="text-foreground/70 text-sm mt-1">{n.reason}</div>
                              </div>
                            </div>
                          )) : (
                            <div className="text-sm text-muted-foreground italic p-4 bg-background/50 rounded-2xl border border-white/5">No significant headwinds detected.</div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-4 pt-6 border-t border-white/5">
                      <Link to="/gex" className="flex-1">
                        <Button className="w-full h-14 text-base font-bold rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 transition-all hover:shadow-[0_0_15px_rgba(var(--primary),0.2)]">
                          Deep Dive GEX <ArrowRight className="ml-2 h-5 w-5" />
                        </Button>
                      </Link>
                      <Link to="/oitracker" className="flex-1">
                        <Button className="w-full h-14 text-base font-bold rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 transition-all hover:shadow-[0_0_15px_rgba(var(--primary),0.2)]">
                          Live OI Tracker <ArrowRight className="ml-2 h-5 w-5" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Expected Move & Volatility Regime - Side by Side */}
            <div className="grid md:grid-cols-2 gap-6">
              
              {/* Expected Move */}
              {expectedMove && (
                <Card className="border border-white/5 bg-card/60 backdrop-blur-md shadow-xl hover:shadow-2xl transition-all group">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-lg font-bold">
                      <div className="flex items-center gap-2">
                        <Activity className="h-5 w-5 text-blue-500" />
                        Expected Move 
                      </div>
                      <Badge variant="outline" className="bg-blue-500/10 text-blue-500 border-blue-500/20">{expectedMove.confidence}% Conf</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-6">
                      <div className="flex items-center justify-between p-4 bg-background/50 rounded-xl border border-white/5 shadow-inner">
                        <div>
                          <div className="text-xs text-muted-foreground uppercase tracking-wider font-semibold mb-1">Priced Move</div>
                          <div className="text-3xl font-black text-foreground">±{expectedMove.movePts} <span className="text-lg text-muted-foreground font-medium">pts</span></div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-muted-foreground uppercase tracking-wider font-semibold mb-1">Percentage</div>
                          <div className="text-2xl font-bold text-blue-500">{expectedMove.movePct}%</div>
                        </div>
                      </div>

                      {expectedMove.requiredMoves.length > 0 && (
                        <div>
                          <h4 className="text-xs font-bold uppercase text-muted-foreground mb-3 tracking-wider">Breakeven Requirements</h4>
                          <div className="space-y-2">
                            {expectedMove.requiredMoves.map((move, i) => (
                              <div key={i} className="flex justify-between items-center text-sm p-3 bg-blue-500/5 border border-blue-500/10 rounded-lg group-hover:bg-blue-500/10 transition-colors">
                                <span className="font-bold flex items-center gap-2">
                                  <div className={`w-2 h-2 rounded-full ${move.type === 'CE' ? 'bg-green-500' : 'bg-red-500'}`}></div>
                                  {move.strike} {move.type}
                                </span>
                                <span className="font-mono text-muted-foreground font-medium">
                                  {move.moveNeeded.toFixed(0)} pts <span className="text-xs opacity-50">({move.movePct.toFixed(1)}%)</span>
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="p-4 bg-blue-500/10 rounded-xl border border-blue-500/30 shadow-[inset_0_0_15px_rgba(59,130,246,0.05)]">
                        <p className="text-sm font-medium text-blue-100/80 leading-relaxed">{expectedMove.conclusion}</p>
                      </div>

                      <Link to="/straddle">
                        <Button variant="ghost" size="sm" className="w-full hover:bg-blue-500/20 hover:text-blue-400 border border-transparent hover:border-blue-500/30 transition-all rounded-lg">
                          View Straddle Analytics
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Volatility & Decay Regime */}
              {volRegime && (
                <Card className="border border-white/5 bg-card/60 backdrop-blur-md shadow-xl hover:shadow-2xl transition-all group">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-lg font-bold">
                      <div className="flex items-center gap-2">
                        <Flame className="h-5 w-5 text-orange-500 group-hover:animate-pulse" />
                        Volatility Regime
                      </div>
                      <Badge variant="outline" className="bg-orange-500/10 text-orange-500 border-orange-500/20">{volRegime.daysToExpiry} DTE</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-6">
                      {volRegime.ivRank !== null && (
                        <div className="p-4 bg-background/50 rounded-xl border border-white/5 shadow-inner">
                          <div className="flex justify-between items-end mb-2">
                            <div className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">IV Rank</div>
                            <span className="text-2xl font-black text-foreground">{volRegime.ivRank.toFixed(0)}%</span>
                          </div>
                          <div className="h-3 bg-muted/50 rounded-full overflow-hidden border border-white/5 shadow-inner">
                            <div 
                              className={`h-full transition-all duration-1000 ease-out ${volRegime.ivRank > 80 ? 'bg-red-500' : volRegime.ivRank > 50 ? 'bg-orange-500' : 'bg-primary'}`}
                              style={{ width: `${volRegime.ivRank}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-4">
                        <div className="p-4 bg-background/50 rounded-xl border border-white/5 text-center flex flex-col justify-center items-center shadow-inner">
                          <div className="text-xs text-muted-foreground uppercase tracking-wider font-semibold mb-2">Theta Burn</div>
                          <Badge className={`px-3 py-1 text-xs font-bold w-full justify-center ${volRegime.thetaPressure === 'Extreme' || volRegime.thetaPressure === 'High' ? 'bg-red-500/20 text-red-500 hover:bg-red-500/30 border border-red-500/30' : 'bg-primary/20 text-primary hover:bg-primary/30 border border-primary/30'}`}>
                            {volRegime.thetaPressure}
                          </Badge>
                        </div>
                        <div className="p-4 bg-background/50 rounded-xl border border-white/5 text-center flex flex-col justify-center items-center shadow-inner">
                          <div className="text-xs text-muted-foreground uppercase tracking-wider font-semibold mb-2">IV Crush</div>
                          <Badge className={`px-3 py-1 text-xs font-bold w-full justify-center ${volRegime.ivCrushRisk === 'High' ? 'bg-red-500/20 text-red-500 hover:bg-red-500/30 border border-red-500/30' : 'bg-green-500/20 text-green-500 hover:bg-green-500/30 border border-green-500/30'}`}>
                            {volRegime.ivCrushRisk}
                          </Badge>
                        </div>
                      </div>

                      <div className="p-4 bg-orange-500/10 rounded-xl border border-orange-500/30 shadow-[inset_0_0_15px_rgba(249,115,22,0.05)]">
                        <div className="flex items-start gap-3">
                          <Clock className="h-5 w-5 text-orange-500 mt-0.5 flex-shrink-0" />
                          <div>
                            <div className="text-xs uppercase text-orange-500/80 tracking-wider font-bold mb-1">Time Decay Profile</div>
                            <div className="text-sm font-medium text-orange-100/90 leading-relaxed">{volRegime.expiryRisk}</div>
                          </div>
                        </div>
                      </div>

                      <Link to="/ivchart">
                        <Button variant="ghost" size="sm" className="w-full hover:bg-orange-500/20 hover:text-orange-400 border border-transparent hover:border-orange-500/30 transition-all rounded-lg">
                          View IV Surface
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Gamma Context */}
            {gammaContext && (
              <Card className="border border-white/5 bg-card/60 backdrop-blur-md shadow-xl hover:shadow-2xl transition-all">
                <CardHeader className="pb-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-xl font-bold">
                        <Shield className="h-6 w-6 text-purple-500" />
                        Gamma Infrastructure
                      </CardTitle>
                      <CardDescription className="text-sm mt-1">Dealer positioning and structural market levels</CardDescription>
                    </div>
                    <Badge variant="outline" className="px-4 py-1.5 bg-background/50 font-mono self-start md:self-auto border border-white/10">
                      Flip Line: {gammaContext.pinZone || 'N/A'}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      {gammaContext.supportZone && (
                        <div className="p-4 bg-green-500/10 rounded-xl border border-green-500/30 relative overflow-hidden group hover:bg-green-500/20 transition-all">
                          <div className="absolute top-0 right-0 p-2 opacity-20 group-hover:opacity-40 transition-opacity"><TrendingUp className="h-8 w-8 text-green-500" /></div>
                          <div className="text-xs text-green-500/80 font-bold uppercase tracking-wider mb-2">Dark Pool Support</div>
                          <div className="text-xl font-black text-green-500 dark:text-green-400 shadow-sm">
                            {gammaContext.supportZone.low} - {gammaContext.supportZone.high}
                          </div>
                        </div>
                      )}
                      {gammaContext.resistanceZone && (
                        <div className="p-4 bg-red-500/10 rounded-xl border border-red-500/30 relative overflow-hidden group hover:bg-red-500/20 transition-all">
                          <div className="absolute top-0 right-0 p-2 opacity-20 group-hover:opacity-40 transition-opacity"><TrendingDown className="h-8 w-8 text-red-500" /></div>
                          <div className="text-xs text-red-500/80 font-bold uppercase tracking-wider mb-2">Dealer Resistance</div>
                          <div className="text-xl font-black text-red-500 dark:text-red-400 shadow-sm">
                            {gammaContext.resistanceZone.low} - {gammaContext.resistanceZone.high}
                          </div>
                        </div>
                      )}
                      {gammaContext.pinZone && (
                        <div className="p-4 bg-yellow-500/10 rounded-xl border border-yellow-500/30 relative overflow-hidden group hover:bg-yellow-500/20 transition-all">
                          <div className="absolute top-0 right-0 p-2 opacity-20 group-hover:opacity-40 transition-opacity"><Target className="h-8 w-8 text-yellow-500" /></div>
                          <div className="text-xs text-yellow-500/80 font-bold uppercase tracking-wider mb-2">Pin Strike</div>
                          <div className="text-xl font-black text-yellow-500 dark:text-yellow-400 shadow-sm">
                            {gammaContext.pinZone}
                          </div>
                        </div>
                      )}
                      {gammaContext.accelerationZone && (
                        <div className="p-4 bg-purple-500/10 rounded-xl border border-purple-500/30 relative overflow-hidden group hover:bg-purple-500/20 transition-all">
                          <div className="absolute top-0 right-0 p-2 opacity-20 group-hover:opacity-40 transition-opacity"><Zap className="h-8 w-8 text-purple-500" /></div>
                          <div className="text-xs text-purple-500/80 font-bold uppercase tracking-wider mb-2">Vol Trigger</div>
                          <div className="text-sm font-bold text-purple-500 dark:text-purple-400 leading-tight">
                            &gt; {gammaContext.accelerationZone.above || 'N/A'} <br />
                            &lt; {gammaContext.accelerationZone.below || 'N/A'}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="p-5 bg-background/50 rounded-xl border border-white/5 flex items-start gap-4 shadow-inner">
                      <div className="bg-purple-500/20 p-2 rounded-lg text-purple-500 mt-0.5 shadow-sm">
                        <Activity className="h-5 w-5" />
                      </div>
                      <p className="text-base font-medium text-foreground/90 leading-relaxed">{gammaContext.interpretation}</p>
                    </div>

                    <Link to="/gex">
                      <Button variant="outline" className="w-full h-12 rounded-xl border-purple-500/30 hover:bg-purple-500/10 text-purple-500 transition-all font-semibold">
                        Launch Gamma Matrix
                        <ArrowRight className="ml-2 h-4 w-4" />
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Top Strikes to Watch */}
            {topStrikes.length > 0 && (
              <Card className="border border-white/5 bg-card/60 backdrop-blur-md shadow-xl">
                <CardHeader className="pb-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-xl font-bold">
                        <Eye className="h-6 w-6 text-blue-500" />
                        High Conviction Strikes
                      </CardTitle>
                      <CardDescription className="text-sm mt-1">Ranked by liquidity, structural positioning, and edge probability</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {topStrikes.map((strike, i) => (
                      <div key={i} className="group p-5 border border-white/5 rounded-2xl bg-background/40 hover:bg-background/80 hover:border-blue-500/30 transition-all shadow-inner relative overflow-hidden">
                        <div className={`absolute top-0 right-0 w-16 h-16 blur-2xl opacity-20 group-hover:opacity-40 transition-opacity ${strike.type === 'CE' ? 'bg-green-500' : 'bg-red-500'}`}></div>
                        
                        <div className="flex justify-between items-start mb-4">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-blue-500/10 text-blue-500 font-black font-mono border border-blue-500/20">
                              {strike.rank}
                            </div>
                            <div>
                              <span className="text-2xl font-black text-foreground tracking-tight">{strike.strike}</span>
                              <Badge variant="outline" className={`ml-2 px-2 py-0.5 border ${strike.type === 'CE' ? 'text-green-500 bg-green-500/10 border-green-500/20' : 'text-red-500 bg-red-500/10 border-red-500/20'}`}>
                                {strike.type}
                              </Badge>
                            </div>
                          </div>
                          <Badge className={`px-2 py-1 ${strike.score >= 80 ? 'bg-primary/20 text-primary border-primary/30' : 'bg-muted text-muted-foreground'} flex gap-1 items-center font-bold tracking-wider`}>
                            <Target className="w-3 h-3" /> {strike.score}
                          </Badge>
                        </div>

                        <div className="flex gap-4 text-xs font-mono mb-4 text-muted-foreground bg-background/50 p-2 rounded-lg border border-white/5">
                          <div><span className="opacity-50">DIST:</span> <span className="text-foreground/80 font-semibold">{strike.distanceFromSpot.toFixed(1)}%</span></div>
                          <div><span className="opacity-50">OI:</span> <span className="text-foreground/80 font-semibold">{(strike.oi / 100000).toFixed(1)}L</span></div>
                          <div><span className="opacity-50">GEX:</span> <span className="text-foreground/80 font-semibold">{(strike.gex / 1000000).toFixed(1)}M</span></div>
                        </div>

                        <div className="space-y-2 mb-4">
                          {strike.reasons.map((reason, j) => (
                            <div key={j} className="flex items-start gap-2 text-sm text-foreground/80">
                              <CheckCircle2 className="h-4 w-4 text-green-500 mt-0.5 flex-shrink-0" />
                              <span>{reason}</span>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-start gap-2 p-3 bg-orange-500/5 rounded-xl border border-orange-500/20 mt-auto">
                          <AlertTriangle className="h-4 w-4 text-orange-500 flex-shrink-0" />
                          <div className="text-xs text-orange-200/80">
                            <span className="font-bold text-orange-500 pr-1">Risk:</span>{strike.keyRisk}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <Link to="/optionchain" className="block mt-6">
                    <Button variant="outline" className="w-full h-12 rounded-xl border-white/10 hover:bg-white/5 transition-all font-semibold">
                      Open Institutional Option Chain
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            )}

            {/* Buyer Risk Flags */}
            {riskFlags.length > 0 && (
              <Card className="border border-orange-500/20 bg-orange-500/5 backdrop-blur-md shadow-[0_0_30px_rgba(249,115,22,0.05)]">
                <CardHeader className="pb-4">
                  <CardTitle className="flex items-center gap-2 text-xl font-bold text-orange-500 drop-shadow-sm">
                    <AlertTriangle className="h-6 w-6" />
                    Critical Execution Risks
                  </CardTitle>
                  <CardDescription className="text-orange-200/60">Conditions severely impacting buyer profitability</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {riskFlags.map((flag, i) => (
                      <div 
                        key={i} 
                        className={`flex items-start gap-4 p-4 rounded-xl border relative overflow-hidden ${
                          flag.type === 'danger' ? 'bg-red-500/10 border-red-500/30' :
                          flag.type === 'warning' ? 'bg-orange-500/10 border-orange-500/30' :
                          'bg-blue-500/10 border-blue-500/30'
                        }`}
                      >
                        <div className={`absolute top-0 right-0 w-2 h-full ${
                          flag.type === 'danger' ? 'bg-red-500/50' :
                          flag.type === 'warning' ? 'bg-orange-500/50' :
                          'bg-blue-500/50'
                        }`} />
                        <div className={`p-2 rounded-lg flex-shrink-0 ${
                          flag.type === 'danger' ? 'bg-red-500/20' :
                          flag.type === 'warning' ? 'bg-orange-500/20' :
                          'bg-blue-500/20'
                        }`}>
                          {flag.type === 'danger' ? (
                            <AlertCircle className="h-6 w-6 text-red-500" />
                          ) : flag.type === 'warning' ? (
                            <AlertTriangle className="h-6 w-6 text-orange-500" />
                          ) : (
                            <Zap className="h-6 w-6 text-blue-500" />
                          )}
                        </div>
                        <div className="flex-1 pr-6">
                          <div className={`text-base font-bold mb-1 tracking-wide uppercase ${
                            flag.type === 'danger' ? 'text-red-500' :
                            flag.type === 'warning' ? 'text-orange-500' :
                            'text-blue-500'
                          }`}>{flag.category}</div>
                          <div className="text-sm text-foreground/80 leading-relaxed font-medium">{flag.message}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Four Evidence Pillars */}
            {buyerEdge && (
              <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6 pt-4">
                {/* Vol Context Pillar */}
                <Card className="border border-purple-500/20 bg-background/60 backdrop-blur-md relative overflow-hidden group hover:border-purple-500/40 transition-all shadow-lg hover:shadow-purple-500/10">
                  <div className="absolute top-0 left-0 w-full h-1 bg-purple-500 shadow-[0_0_10px_rgba(168,85,247,0.8)]"></div>
                  <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-purple-500/10 rounded-full blur-2xl group-hover:bg-purple-500/20 transition-all"></div>
                  
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-lg font-bold">
                      <Flame className="h-5 w-5 text-purple-500" />
                      Vol Context
                    </CardTitle>
                    <CardDescription className="text-xs uppercase tracking-wider font-semibold">Volatility Risk Premium</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4 relative z-10">
                      <div className="text-center py-2">
                        <div className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-br from-purple-400 to-purple-600 drop-shadow-sm">
                          {volRegime?.ivRank !== null && volRegime?.ivRank !== undefined ? `${volRegime.ivRank.toFixed(0)}%` : '—'}
                        </div>
                        <div className="text-xs text-muted-foreground uppercase tracking-wider font-bold mt-1">IV Percentile</div>
                      </div>
                      <div className="text-xs space-y-2 p-3 bg-purple-500/5 rounded-xl border border-purple-500/10">
                        <div className="flex justify-between items-center">
                          <span className="text-muted-foreground font-medium">Theta:</span>
                          <span className={`font-bold ${volRegime?.thetaPressure === 'Extreme' ? 'text-red-400' : 'text-foreground'}`}>
                            {volRegime?.thetaPressure || 'N/A'}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-muted-foreground font-medium">Crush:</span>
                          <span className={`font-bold ${volRegime?.ivCrushRisk === 'High' ? 'text-red-400' : 'text-foreground'}`}>
                            {volRegime?.ivCrushRisk || 'N/A'}
                          </span>
                        </div>
                      </div>
                      <Link to="/ivchart">
                        <Button variant="ghost" size="sm" className="w-full text-xs font-semibold hover:bg-purple-500/10 hover:text-purple-400 border border-transparent hover:border-purple-500/30 rounded-lg">
                          Analyze Surface <ArrowRight className="ml-1 h-3 w-3" />
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>

                {/* Structural Floor Pillar */}
                <Card className="border border-blue-500/20 bg-background/60 backdrop-blur-md relative overflow-hidden group hover:border-blue-500/40 transition-all shadow-lg hover:shadow-blue-500/10">
                  <div className="absolute top-0 left-0 w-full h-1 bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.8)]"></div>
                  <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-blue-500/10 rounded-full blur-2xl group-hover:bg-blue-500/20 transition-all"></div>
                  
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-lg font-bold">
                      <Shield className="h-5 w-5 text-blue-500" />
                      Structural Floor
                    </CardTitle>
                    <CardDescription className="text-xs uppercase tracking-wider font-semibold">Gamma Flip Proximity</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4 relative z-10">
                      <div className="text-center py-2">
                        <div className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-br from-blue-400 to-blue-600 drop-shadow-sm line-clamp-1">
                          {gammaContext?.pinZone || '—'}
                        </div>
                        <div className="text-xs text-muted-foreground uppercase tracking-wider font-bold mt-1">Gamma Flip</div>
                      </div>
                      <div className="text-xs space-y-2 p-3 bg-blue-500/5 rounded-xl border border-blue-500/10 line-clamp-2">
                        {gammaContext?.supportZone && (
                          <div className="flex justify-between items-center">
                            <span className="text-muted-foreground font-medium">Bids:</span>
                            <span className="font-bold text-green-400">{gammaContext.supportZone.low}</span>
                          </div>
                        )}
                        {gammaContext?.resistanceZone && (
                          <div className="flex justify-between items-center">
                            <span className="text-muted-foreground font-medium">Asks:</span>
                            <span className="font-bold text-red-400">{gammaContext.resistanceZone.high}</span>
                          </div>
                        )}
                        {(!gammaContext?.supportZone && !gammaContext?.resistanceZone) && (
                          <div className="text-center text-muted-foreground italic">No distinct zones found</div>
                        )}
                      </div>
                      <Link to="/gex">
                        <Button variant="ghost" size="sm" className="w-full text-xs font-semibold hover:bg-blue-500/10 hover:text-blue-400 border border-transparent hover:border-blue-500/30 rounded-lg">
                          View Matrix <ArrowRight className="ml-1 h-3 w-3" />
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>

                {/* Flow/Momentum Pillar */}
                <Card className="border border-green-500/20 bg-background/60 backdrop-blur-md relative overflow-hidden group hover:border-green-500/40 transition-all shadow-lg hover:shadow-green-500/10">
                  <div className="absolute top-0 left-0 w-full h-1 bg-green-500 shadow-[0_0_10px_rgba(34,197,94,0.8)]"></div>
                  <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-green-500/10 rounded-full blur-2xl group-hover:bg-green-500/20 transition-all"></div>
                  
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-lg font-bold">
                      <TrendingUp className="h-5 w-5 text-green-500" />
                      Orderflow
                    </CardTitle>
                    <CardDescription className="text-xs uppercase tracking-wider font-semibold">Delta Acceleration</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4 relative z-10">
                      <div className="text-center py-2">
                        <div className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-br from-green-400 to-green-600 drop-shadow-sm">
                          {buyerEdge.positives.find(p => p.factor.includes('Flow'))?.impact || '—'}
                        </div>
                        <div className="text-xs text-muted-foreground uppercase tracking-wider font-bold mt-1">Flow Score</div>
                      </div>
                      <div className="text-xs text-foreground/80 font-medium p-3 bg-green-500/5 rounded-xl border border-green-500/10 h-[52px] flex items-center justify-center text-center leading-relaxed">
                        {buyerEdge.positives.find(p => p.factor.includes('Flow'))?.reason || 'Momentum indicators tracking market flow'}
                      </div>
                      <Link to="/oitracker">
                        <Button variant="ghost" size="sm" className="w-full text-xs font-semibold hover:bg-green-500/10 hover:text-green-400 border border-transparent hover:border-green-500/30 rounded-lg">
                          Live Tracker <ArrowRight className="ml-1 h-3 w-3" />
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>

                {/* Liquidity Pillar */}
                <Card className="border border-orange-500/20 bg-background/60 backdrop-blur-md relative overflow-hidden group hover:border-orange-500/40 transition-all shadow-lg hover:shadow-orange-500/10">
                  <div className="absolute top-0 left-0 w-full h-1 bg-orange-500 shadow-[0_0_10px_rgba(249,115,22,0.8)]"></div>
                  <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-orange-500/10 rounded-full blur-2xl group-hover:bg-orange-500/20 transition-all"></div>
                  
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-lg font-bold">
                      <Eye className="h-5 w-5 text-orange-500" />
                      Liquidity
                    </CardTitle>
                    <CardDescription className="text-xs uppercase tracking-wider font-semibold">OI Divergence</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4 relative z-10">
                      <div className="text-center py-2">
                        <div className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-br from-orange-400 to-orange-600 drop-shadow-sm">
                          {buyerEdge.positives.find(p => p.factor.includes('Liquidity'))?.impact || 
                           buyerEdge.negatives.find(n => n.factor.includes('Liquidity'))?.impact || '—'}
                        </div>
                        <div className="text-xs text-muted-foreground uppercase tracking-wider font-bold mt-1">Divergence Score</div>
                      </div>
                      <div className="text-xs text-foreground/80 font-medium p-3 bg-orange-500/5 rounded-xl border border-orange-500/10 h-[52px] flex items-center justify-center text-center leading-relaxed">
                        {buyerEdge.positives.find(p => p.factor.includes('Liquidity'))?.reason || 
                         buyerEdge.negatives.find(n => n.factor.includes('Liquidity'))?.reason || 
                         'OI build-up and divergence analysis'}
                      </div>
                      <Link to="/maxpain">
                        <Button variant="ghost" size="sm" className="w-full text-xs font-semibold hover:bg-orange-500/10 hover:text-orange-400 border border-transparent hover:border-orange-500/30 rounded-lg">
                          Pain Profile <ArrowRight className="ml-1 h-3 w-3" />
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* Compliance */}
            <div className="text-center text-xs text-muted-foreground border-t pt-4 space-y-1">
              <p className="font-semibold">Educational analytics only. Not investment advice. No guaranteed returns.</p>
              <p>Intelligence aggregated from market data. Use as decision support, not as a substitute for your own judgment.</p>
              <p>Execution remains user-controlled. Past performance does not guarantee future results.</p>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  )
}
