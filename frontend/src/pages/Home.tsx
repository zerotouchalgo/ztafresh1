import { useState, useEffect } from 'react'

import { 
  TrendingUp, TrendingDown, Activity, Zap, Moon, Sun, Clock, 
  Wifi, WifiOff, RefreshCw, Target, AlertTriangle, Brain,
  Globe, Newspaper, ArrowUpCircle, ArrowDownCircle,
  Sunrise, ChevronRight, Info, BarChart3, Layers
} from 'lucide-react'
import { Footer } from '@/components/layout/Footer'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useThemeStore } from '@/stores/themeStore'

import { webClient } from '@/api/client'

interface MarketData {
  symbol: string
  spot_price: number
  change: number
  change_percent: number
  open: number
  high: number
  low: number
  previous_close: number
  data_source: string
  market_status: 'open' | 'closed' | 'unknown'
  timestamp: string
}



interface GlobalCue {
  label: string
  value: string
  sentiment: 'positive' | 'negative' | 'neutral'
  note: string
}

interface LocalEvent {
  event: string
  impact: 'high' | 'medium' | 'low'
  note: string
}

interface TradeSetup {
  rank: number
  symbol: string
  strike: number
  type: 'CE' | 'PE'
  entry_zone: string
  target: string
  stop_loss: string
  confidence: number
  rationale: string
  timing: string
}

interface DiiFlowItem {
  bias: string
  label: string
  colour: string
}

interface PremarketData {
  underlying: string
  prev_close: number
  change_pct: number
  atm_strike: number
  summary_text: string
  dii_fii: {
    fii: DiiFlowItem
    dii: DiiFlowItem
    reason: string
    disclaimer: string
  }
  global_cues: GlobalCue[]
  local_events: LocalEvent[]
  trade_setups: TradeSetup[]
  generated_at: string
  next_session: string
}

interface LiveSetup {
  rank: number
  symbol: string
  strike: number
  type: 'CE' | 'PE'
  entry_zone: string
  target: string
  stop_loss: string
  confidence: number
  rationale: string
  timing: string
}

interface LiveSummaryData {
  underlying: string
  spot_price: number
  change_pct: number
  atm_strike: number
  trend_status: { label: string, color: string }
  indicators: {
    order_flow: { status: string, color: string, desc: string }
    options_gamma: { status: string, desc: string }
    vol_regime: { status: string, desc: string }
  }
  trade_setups: LiveSetup[]
  generated_at: string
}

export default function Home() {
  const { mode, toggleMode } = useThemeStore()

  const [symbol, setSymbol] = useState('NIFTY')
  const [marketData, setMarketData] = useState<MarketData | null>(null)
  const [loading, setLoading] = useState(false)
  
  const [premarketData, setPremarketData] = useState<PremarketData | null>(null)
  const [premarketLoading, setPremarketLoading] = useState(false)

  const [liveSummaryData, setLiveSummaryData] = useState<LiveSummaryData | null>(null)
  const [liveSummaryLoading, setLiveSummaryLoading] = useState(false)

  // IST off-market detection — market open Mon–Fri 09:15–15:30
  const isOffMarket = (() => {
    const now = new Date()
    // Convert to IST (UTC+5:30)
    const istOffset = 5.5 * 60 * 60 * 1000
    const ist = new Date(now.getTime() + istOffset + now.getTimezoneOffset() * 60 * 1000)
    const day = ist.getDay() // 0=Sun, 6=Sat
    if (day === 0 || day === 6) return true
    const h = ist.getHours(), m = ist.getMinutes()
    const mins = h * 60 + m
    return mins < 9 * 60 + 15 || mins > 15 * 60 + 30
  })()

  // Fetch market data
  const fetchMarketData = async () => {
    setLoading(true)
    try {
      const response = await webClient.get('/api/v1/intelligence/buyer-edge', {
        params: {
          underlying: symbol,
          exchange: 'NFO',
          expiry_date: getNextExpiry()
        }
      })

      if (response.data.status === 'success') {
        const data: MarketData = {
          symbol: symbol,
          spot_price: response.data.spot_price || 0,
          change: response.data.change || 0,
          change_percent: response.data.change_percent || 0,
          open: response.data.open || 0,
          high: response.data.high || 0,
          low: response.data.low || 0,
          previous_close: response.data.previous_close || 0,
          data_source: response.data.data_source || 'unknown',
          market_status: response.data.market_status || 'unknown',
          timestamp: response.data.timestamp || new Date().toISOString()
        }
        setMarketData(data)
      }
    } catch (error) {
      console.error('Failed to fetch market data:', error)
    } finally {
      setLoading(false)
    }
  }



  const getNextExpiry = () => {
    const today = new Date()
    const dayOfWeek = today.getDay()
    const daysUntilThursday = (4 - dayOfWeek + 7) % 7 || 7
    const nextThursday = new Date(today)
    nextThursday.setDate(today.getDate() + daysUntilThursday)
    
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
    const day = String(nextThursday.getDate()).padStart(2, '0')
    const month = months[nextThursday.getMonth()]
    const year = String(nextThursday.getFullYear()).slice(-2)
    
    return `${day}${month}${year}`
  }

  useEffect(() => {
    fetchMarketData()
    const interval = setInterval(fetchMarketData, 30000)
    return () => clearInterval(interval)
  }, [symbol])



  // Fetch premarket summary on mount (off-market hours only)
  const fetchPremarketSummary = async () => {
    setPremarketLoading(true)
    try {
      const response = await webClient.get('/api/v1/intelligence/premarket-summary', {
        params: { underlying: symbol }
      })
      if (response.data.status === 'success') {
        setPremarketData(response.data as PremarketData)
      }
    } catch (error) {
      console.error('Premarket summary fetch failed:', error)
    } finally {
      setPremarketLoading(false)
    }
  }

  // Fetch Live Summary on mount (market hours only)
  const fetchLiveSummary = async () => {
    if (isOffMarket) return // Don't fetch live summary when off-market
    setLiveSummaryLoading(true)
    try {
      const response = await webClient.get('/api/v1/intelligence/live-summary', {
        params: { underlying: symbol }
      })
      if (response.data.status === 'success') {
        setLiveSummaryData(response.data as LiveSummaryData)
      }
    } catch (error) {
      console.error('Live summary fetch failed:', error)
    } finally {
      setLiveSummaryLoading(false)
    }
  }

  useEffect(() => {
    if (isOffMarket) {
      fetchPremarketSummary()
      const interval = setInterval(fetchPremarketSummary, 15 * 60 * 1000)
      return () => clearInterval(interval)
    }
  }, [symbol, isOffMarket])

  useEffect(() => {
    if (!isOffMarket) {
      fetchLiveSummary()
      const interval = setInterval(fetchLiveSummary, 30000) // Poll every 30s during market hours
      return () => clearInterval(interval)
    }
  }, [symbol, isOffMarket])



  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20">
      <div className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <h1 className="text-2xl font-bold bg-gradient-to-r from-primary to-primary/60 bg-clip-text text-transparent">
              ZeroTouch
            </h1>
            
            <div className="flex items-center gap-2">
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="px-3 py-1.5 rounded-md border bg-background text-sm font-medium"
              >
                <option value="NIFTY">NIFTY</option>
                <option value="BANKNIFTY">BANKNIFTY</option>
                <option value="FINNIFTY">FINNIFTY</option>
              </select>
              
              {marketData && (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-muted">
                  <span className="text-lg font-bold">
                    ₹{marketData.spot_price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                  <span className={`text-sm font-medium ${marketData.change_percent >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                    {marketData.change_percent >= 0 ? '+' : ''}{marketData.change_percent.toFixed(2)}%
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              {marketData?.market_status === 'open' ? (
                <>
                  <Wifi className="h-4 w-4 text-green-500" />
                  <span className="text-sm text-green-500 font-medium">NSE Market: Live</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-4 w-4 text-orange-500" />
                  <span className="text-sm text-orange-500 font-medium">NSE Market: Closed</span>
                </>
              )}
            </div>

            <Button variant="ghost" size="sm" onClick={fetchMarketData} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>

            <Button variant="ghost" size="sm" onClick={toggleMode}>
              {mode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>


          </div>
        </div>
      </div>

      {/* Live Scrolling Ticker */}
      <div className="border-b bg-gradient-to-r from-card/80 via-card/50 to-card/80 backdrop-blur-sm overflow-hidden relative">
        <style>{`
          @keyframes scroll-left {
            0% { transform: translateX(0); }
            100% { transform: translateX(-50%); }
          }
          .animate-scroll {
            animation: scroll-left 60s linear infinite;
          }
          .animate-scroll:hover {
            animation-play-state: paused;
          }
        `}</style>
        <div className="flex items-center gap-8 py-2.5 animate-scroll">
          {/* Duplicate content for seamless loop */}
          {[1, 2].map((iteration) => (
            <div key={iteration} className="flex items-center gap-8 shrink-0">
              <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/30">
                <Zap className="h-3 w-3 text-primary" />
                <span className="text-xs font-bold text-primary">LIVE</span>
              </div>
              
              {marketData && (
                <>
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-muted-foreground">{symbol}:</span>
                    <span className="font-bold text-foreground">
                      ₹{marketData.spot_price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                    <span className={`font-bold ${marketData.change_percent >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {marketData.change_percent >= 0 ? '▲' : '▼'} {Math.abs(marketData.change_percent).toFixed(2)}%
                    </span>
                  </div>

                  <div className="h-4 w-px bg-border/50" />

                  <div className="flex items-center gap-2 text-xs">
                    <TrendingUp className="h-3 w-3 text-green-400" />
                    <span className="text-muted-foreground">High:</span>
                    <span className="font-bold text-green-400">
                      ₹{marketData.high.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="h-4 w-px bg-border/50" />

                  <div className="flex items-center gap-2 text-xs">
                    <TrendingDown className="h-3 w-3 text-red-400" />
                    <span className="text-muted-foreground">Low:</span>
                    <span className="font-bold text-red-400">
                      ₹{marketData.low.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="h-4 w-px bg-border/50" />

                  <div className="flex items-center gap-2 text-xs">
                    <Target className="h-3 w-3 text-blue-400" />
                    <span className="text-muted-foreground">ATM Strike:</span>
                    <span className="font-bold text-blue-400">
                      {Math.round(marketData.spot_price / 50) * 50}
                    </span>
                  </div>

                  <div className="h-4 w-px bg-border/50" />

                  <div className="flex items-center gap-2 text-xs">
                    <Activity className="h-3 w-3 text-purple-400" />
                    <span className="text-muted-foreground">Range:</span>
                    <span className="font-bold text-purple-400">
                      {(marketData.high - marketData.low).toFixed(2)} pts
                    </span>
                  </div>

                  <div className="h-4 w-px bg-border/50" />

                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Prev Close:</span>
                    <span className="font-bold text-foreground">
                      ₹{marketData.previous_close.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="h-4 w-px bg-border/50" />

                  {marketData.market_status === 'open' ? (
                    <div className="flex items-center gap-2 px-2 py-1 rounded bg-green-500/10 border border-green-500/30">
                      <div className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                      <span className="text-xs font-bold text-green-400">Market Open</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 px-2 py-1 rounded bg-orange-500/10 border border-orange-500/30">
                      <div className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                      <span className="text-xs font-bold text-orange-400">Market Closed</span>
                    </div>
                  )}

                  <div className="h-4 w-px bg-border/50" />

                  <div className="flex items-center gap-2 text-xs">
                    <AlertTriangle className="h-3 w-3 text-yellow-400" />
                    <span className="text-yellow-400 font-medium">
                      {marketData.change_percent > 1 ? 'Strong Bullish Momentum' :
                       marketData.change_percent < -1 ? 'Strong Bearish Pressure' :
                       marketData.change_percent > 0.5 ? 'Bullish Bias' :
                       marketData.change_percent < -0.5 ? 'Bearish Bias' :
                       'Range-Bound Trading'}
                    </span>
                  </div>

                  <div className="h-4 w-px bg-border/50" />

                  <div className="flex items-center gap-2 text-xs">
                    <Clock className="h-3 w-3 text-muted-foreground" />
                    <span className="text-muted-foreground">
                      Updated: {new Date(marketData.timestamp).toLocaleTimeString('en-IN', { 
                        hour: '2-digit', 
                        minute: '2-digit' 
                      })}
                    </span>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="container px-4 py-8">

        {/* ═══════════════════════════════════════════════════
            LIVE MARKET INTELLIGENCE PANEL (market hours only)
            ═══════════════════════════════════════════════════ */}
        {!isOffMarket && liveSummaryData && (
          <div className="mb-6">
            <div style={{
              background: 'linear-gradient(135deg, rgba(45,212,191,0.25) 0%, rgba(59,130,246,0.25) 50%, rgba(45,212,191,0.1) 100%)',
              borderRadius: '16px',
              padding: '2px'
            }}>
              <div style={{
                background: 'rgba(10,15,25,0.92)',
                borderRadius: '14px',
                backdropFilter: 'blur(16px)'
              }} className="p-4">
                
                {/* ── Panel header ─────────────────────────── */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <div style={{
                      background: 'linear-gradient(90deg,#2dd4bf,#3b82f6)',
                      borderRadius: '8px',
                      padding: '4px 10px'
                    }} className="flex items-center gap-1.5 shadow-[0_0_15px_rgba(45,212,191,0.3)]">
                      <Target className="h-3.5 w-3.5 text-white" />
                      <span className="text-xs font-bold text-white tracking-wide">LIVE MARKET EDGE</span>
                    </div>
                    <div className="flex items-center gap-1.5 ml-2">
                      <div className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse shadow-[0_0_10px_rgba(45,212,191,0.8)]" />
                      <span className="text-xs text-teal-400 font-medium tracking-wide">Scanning Institutional Flows</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {liveSummaryLoading && (
                      <RefreshCw className="h-3.5 w-3.5 text-teal-400 animate-spin" />
                    )}
                    <span className="text-xs text-muted-foreground mr-1">
                      Updated: {liveSummaryData.generated_at}
                    </span>
                  </div>
                </div>

                {/* ── Panel Content Grid ───────────────────── */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                  
                  {/* Left Column: Intraday Trend & Premium Indicators */}
                  <div className="col-span-1 md:col-span-5 flex flex-col gap-4">
                    
                    {/* Intraday Summary Card */}
                    <div className="bg-white/5 border border-white/10 rounded-xl p-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-semibold">{liveSummaryData.underlying} Intraday</span>
                        <Badge variant="outline" style={{ 
                          borderColor: liveSummaryData.trend_status.color === 'green' ? 'rgba(74,222,128,0.3)' : 
                                      liveSummaryData.trend_status.color === 'red' ? 'rgba(248,113,113,0.3)' : 'rgba(250,204,21,0.3)',
                          color: liveSummaryData.trend_status.color === 'green' ? '#4ade80' : 
                                liveSummaryData.trend_status.color === 'red' ? '#f87171' : '#facc15'
                        }}>
                          {liveSummaryData.trend_status.label}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed mt-1">
                        ATM Strike actively traded at <span className="font-bold text-foreground">₹{liveSummaryData.atm_strike}</span>. 
                        Spot change today is <span className={`font-bold ${liveSummaryData.change_pct > 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {liveSummaryData.change_pct > 0 ? '+' : ''}{liveSummaryData.change_pct.toFixed(2)}%
                        </span>.
                      </p>
                    </div>

                    {/* Premium Indicators */}
                    <div className="grid grid-cols-1 divide-y divide-white/5 bg-background/50 rounded-xl border border-white/5">
                      <div className="p-3 flex items-start gap-3">
                        <Activity className="h-4 w-4 text-orange-400 mt-0.5 shrink-0" />
                        <div>
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-xs font-semibold text-foreground">Order Flow Heat:</span>
                            <span className="text-xs font-bold" style={{ color: liveSummaryData.indicators.order_flow.color }}>
                              {liveSummaryData.indicators.order_flow.status}
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground">{liveSummaryData.indicators.order_flow.desc}</span>
                        </div>
                      </div>
                      
                      <div className="p-3 flex items-start gap-3">
                        <BarChart3 className="h-4 w-4 text-purple-400 mt-0.5 shrink-0" />
                        <div>
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-xs font-semibold text-foreground">Options Gamma Estimate:</span>
                            <Badge variant="secondary" className="text-[10px] h-4 px-1">{liveSummaryData.indicators.options_gamma.status}</Badge>
                          </div>
                          <span className="text-[11px] text-muted-foreground">{liveSummaryData.indicators.options_gamma.desc}</span>
                        </div>
                      </div>

                      <div className="p-3 flex items-start gap-3">
                        <Zap className="h-4 w-4 text-amber-400 mt-0.5 shrink-0" />
                        <div>
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-xs font-semibold text-foreground">Volatility Regime:</span>
                            <span className="text-xs font-medium text-amber-400">{liveSummaryData.indicators.vol_regime.status}</span>
                          </div>
                          <span className="text-[11px] text-muted-foreground">{liveSummaryData.indicators.vol_regime.desc}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: High-Confidence Algorithmic Setups */}
                  <div className="col-span-1 md:col-span-7">
                    <div className="flex flex-col gap-3 h-full justify-between">
                      <div className="flex items-center gap-2 mb-1">
                        <Layers className="h-4 w-4 text-teal-400" />
                        <h4 className="text-sm font-bold text-foreground">High-Conviction Intraday Setups</h4>
                      </div>
                      
                      {liveSummaryData.trade_setups.map((setup) => (
                        <div key={setup.rank} 
                             className={`relative rounded-xl border p-3 flex flex-col justify-center transition-colors
                                       ${setup.type === 'CE' 
                                          ? 'bg-green-500/5 border-green-500/20 hover:border-green-500/40' 
                                          : 'bg-red-500/5 border-red-500/20 hover:border-red-500/40'}`}>
                          
                          {/* Confidence Badge */}
                          <div className="absolute -top-2 -right-2">
                             <div className={`px-2 py-0.5 rounded-full text-[10px] font-bold shadow-lg
                                            ${setup.confidence >= 80 ? 'bg-teal-500 text-white' : 
                                              setup.confidence >= 65 ? 'bg-amber-500 text-white' : 'bg-gray-600 text-white'}`}>
                               {setup.confidence}% Conviction
                             </div>
                          </div>

                          <div className="flex justify-between items-start mb-2">
                            <div className="flex items-center gap-2">
                              <div className={`flex items-center justify-center h-6 w-6 rounded-full 
                                            ${setup.type === 'CE' ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'}`}>
                                {setup.type === 'CE' ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                              </div>
                              <h5 className="font-bold text-sm">
                                {setup.symbol} {setup.strike} {setup.type}
                              </h5>
                            </div>
                            <div className="flex items-center gap-1.5 text-xs">
                               <Clock className="h-3 w-3 text-muted-foreground" />
                               <span className="text-muted-foreground font-medium">{setup.timing}</span>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-3 mb-2 bg-background/40 rounded-lg p-2 border border-white/5">
                            <div>
                               <span className="text-[10px] text-muted-foreground block mb-0.5 uppercase tracking-wider">Entry Zone</span>
                               <span className={`font-mono text-xs font-bold ${setup.type === 'CE' ? 'text-green-400' : 'text-red-400'}`}>
                                 {setup.entry_zone}
                               </span>
                            </div>
                            <div className="text-center">
                               <span className="text-[10px] text-muted-foreground block mb-0.5 uppercase tracking-wider">Target</span>
                               <span className={`font-mono text-xs font-bold ${setup.type === 'CE' ? 'text-green-400' : 'text-red-400'}`}>
                                 {setup.target}
                               </span>
                            </div>
                            <div className="text-right">
                               <span className="text-[10px] text-muted-foreground block mb-0.5 uppercase tracking-wider">Stop Loss</span>
                               <span className="font-mono text-xs font-bold text-foreground">
                                 {setup.stop_loss}
                               </span>
                            </div>
                          </div>

                          <div className="flex items-start gap-1.5 mt-1 border-t border-white/5 pt-2">
                            <ChevronRight className={`h-3 w-3 mt-0.5 shrink-0 ${setup.type === 'CE' ? 'text-green-500/70' : 'text-red-500/70'}`} />
                            <p className="text-[11px] text-muted-foreground leading-snug pr-4">
                              {setup.rationale}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════
            PREMARKET INTELLIGENCE PANEL (off-market hours only)
            ═══════════════════════════════════════════════════ */}
        {isOffMarket && (
          <div className="mb-6">
            {/* Gradient border wrapper */}
            <div style={{
              background: 'linear-gradient(135deg, rgba(251,191,36,0.25) 0%, rgba(139,92,246,0.25) 50%, rgba(251,191,36,0.1) 100%)',
              borderRadius: '16px',
              padding: '2px'
            }}>
              <div style={{
                background: 'rgba(10,10,20,0.92)',
                borderRadius: '14px',
                backdropFilter: 'blur(16px)'
              }} className="p-4">

                {/* ── Panel header ─────────────────────────── */}
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div style={{
                      background: 'linear-gradient(90deg,#f59e0b,#8b5cf6)',
                      borderRadius: '8px',
                      padding: '4px 10px'
                    }} className="flex items-center gap-1.5">
                      <Sunrise className="h-3.5 w-3.5 text-white" />
                      <span className="text-xs font-bold text-white tracking-wide">PRE-MARKET INTEL</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                      <span className="text-xs text-amber-400 font-medium">Preparing for next session</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {premarketData && (
                      <span className="text-xs text-muted-foreground">
                        Updated: {premarketData.generated_at}
                      </span>
                    )}
                    {premarketLoading && (
                      <RefreshCw className="h-3.5 w-3.5 text-amber-400 animate-spin" />
                    )}
                    <Badge variant="outline" className="text-xs border-amber-500/40 text-amber-400">
                      <Clock className="h-3 w-3 mr-1" />
                      {premarketData?.next_session ?? 'Next: 09:15 IST'}
                    </Badge>
                  </div>
                </div>

                {premarketLoading && !premarketData ? (
                  <div className="flex items-center justify-center py-6 gap-3">
                    <RefreshCw className="h-5 w-5 text-amber-400 animate-spin" />
                    <span className="text-sm text-muted-foreground">Generating premarket analysis…</span>
                  </div>
                ) : premarketData ? (
                  <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">

                    {/* ── LEFT: Narrative + Global Cues + Events (3/5) ─── */}
                    <div className="lg:col-span-3 space-y-3">

                      {/* Summary narrative */}
                      <div style={{
                        background: 'rgba(251,191,36,0.06)',
                        border: '1px solid rgba(251,191,36,0.2)',
                        borderRadius: '10px'
                      }} className="p-3">
                        <div className="flex items-start gap-2">
                          <Brain className="h-4 w-4 text-amber-400 mt-0.5 flex-shrink-0" />
                          <p className="text-xs text-foreground/90 leading-relaxed line-clamp-3">
                            {premarketData.summary_text}
                          </p>
                        </div>
                      </div>

                      {/* Global cues row */}
                      <div>
                        <div className="flex items-center gap-1.5 mb-2">
                          <Globe className="h-3.5 w-3.5 text-blue-400" />
                          <span className="text-xs font-semibold text-blue-400 uppercase tracking-wider">Global Cues</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {premarketData.global_cues.map((cue, i) => (
                            <div key={i} style={{
                              background: 'rgba(255,255,255,0.04)',
                              border: `1px solid ${cue.sentiment === 'positive' ? 'rgba(34,197,94,0.25)' : cue.sentiment === 'negative' ? 'rgba(239,68,68,0.25)' : 'rgba(107,114,128,0.25)'}`,
                              borderRadius: '8px'
                            }} className="p-2">
                              <div className="text-xs text-muted-foreground mb-0.5 truncate">{cue.label}</div>
                              <div className={`text-sm font-bold ${cue.sentiment === 'positive' ? 'text-green-400' : cue.sentiment === 'negative' ? 'text-red-400' : 'text-gray-400'}`}>
                                {cue.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Local events */}
                      <div>
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <Newspaper className="h-3.5 w-3.5 text-purple-400" />
                          <span className="text-xs font-semibold text-purple-400 uppercase tracking-wider">Domestic Events</span>
                        </div>
                        <div className="space-y-1.5">
                          {premarketData.local_events.map((ev, i) => (
                            <div key={i} className="flex items-start gap-2" style={{
                              background: 'rgba(255,255,255,0.03)',
                              border: `1px solid ${ev.impact === 'high' ? 'rgba(239,68,68,0.2)' : ev.impact === 'medium' ? 'rgba(251,191,36,0.2)' : 'rgba(107,114,128,0.15)'}`,
                              borderRadius: '7px',
                              padding: '6px 8px'
                            }}>
                              <Badge
                                variant="outline"
                                className={`text-xs shrink-0 ${ev.impact === 'high' ? 'border-red-500/40 text-red-400' : ev.impact === 'medium' ? 'border-amber-500/40 text-amber-400' : 'border-gray-500/40 text-gray-400'}`}
                              >
                                {ev.impact.toUpperCase()}
                              </Badge>
                              <div>
                                <div className="text-xs font-medium">{ev.event}</div>
                                <div className="text-xs text-muted-foreground line-clamp-1">{ev.note}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* ── RIGHT: DII/FII + Trade Setups (2/5) ─── */}
                    <div className="lg:col-span-2 space-y-3">

                      {/* DII / FII Institutional Flows */}
                      <div style={{
                        background: 'rgba(139,92,246,0.07)',
                        border: '1px solid rgba(139,92,246,0.25)',
                        borderRadius: '10px'
                      }} className="p-3">
                        <div className="text-xs font-semibold text-violet-400 uppercase tracking-wider mb-2">Institutional Flow Hints</div>
                        <div className="grid grid-cols-2 gap-2 mb-2">
                          <div className="text-center p-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)' }}>
                            <div className="text-xs text-muted-foreground mb-1">FII</div>
                            <div className={`text-sm font-bold flex items-center justify-center gap-1 ${
                              premarketData.dii_fii.fii.colour === 'green' ? 'text-green-400' :
                              premarketData.dii_fii.fii.colour === 'red' ? 'text-red-400' :
                              premarketData.dii_fii.fii.colour === 'orange' ? 'text-orange-400' : 'text-gray-400'
                            }`}>
                              {premarketData.dii_fii.fii.colour === 'green' ? <ArrowUpCircle className="h-3.5 w-3.5" /> : 
                               premarketData.dii_fii.fii.colour === 'red' ? <ArrowDownCircle className="h-3.5 w-3.5" /> : null}
                              {premarketData.dii_fii.fii.bias}
                            </div>
                          </div>
                          <div className="text-center p-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)' }}>
                            <div className="text-xs text-muted-foreground mb-1">DII</div>
                            <div className={`text-sm font-bold flex items-center justify-center gap-1 ${
                              premarketData.dii_fii.dii.colour === 'green' ? 'text-green-400' :
                              premarketData.dii_fii.dii.colour === 'red' ? 'text-red-400' :
                              premarketData.dii_fii.dii.colour === 'orange' ? 'text-orange-400' : 'text-gray-400'
                            }`}>
                              {premarketData.dii_fii.dii.colour === 'green' ? <ArrowUpCircle className="h-3.5 w-3.5" /> : 
                               premarketData.dii_fii.dii.colour === 'red' ? <ArrowDownCircle className="h-3.5 w-3.5" /> : null}
                              {premarketData.dii_fii.dii.bias}
                            </div>
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-2">{premarketData.dii_fii.reason}</p>
                        <div className="flex items-center gap-1 mt-1.5">
                          <Info className="h-3 w-3 text-muted-foreground/60 shrink-0" />
                          <span className="text-xs text-muted-foreground/60 line-clamp-1">{premarketData.dii_fii.disclaimer}</span>
                        </div>
                      </div>

                      {/* Trade Setups */}
                      <div>
                        <div className="flex items-center gap-1.5 mb-2">
                          <Target className="h-3.5 w-3.5 text-amber-400" />
                          <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider">High-Confidence Setups</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                          {premarketData.trade_setups.map((setup, i) => (
                            <div key={i} style={{
                              background: setup.confidence >= 70
                                ? 'rgba(34,197,94,0.07)'
                                : setup.confidence >= 60
                                  ? 'rgba(251,191,36,0.07)'
                                  : 'rgba(255,255,255,0.04)',
                              border: `1px solid ${setup.confidence >= 70 ? 'rgba(34,197,94,0.3)' : setup.confidence >= 60 ? 'rgba(251,191,36,0.3)' : 'rgba(107,114,128,0.2)'}`,
                              borderRadius: '10px'
                            }} className="p-2.5">
                              <div className="flex items-center justify-between mb-1.5">
                                <div className="flex items-center gap-1.5">
                                  <Target className={`h-3.5 w-3.5 ${setup.type === 'CE' ? 'text-green-400' : 'text-red-400'}`} />
                                  <span className="text-sm font-bold">
                                    {setup.symbol} {setup.strike} <span className={setup.type === 'CE' ? 'text-green-400' : 'text-red-400'}>{setup.type}</span>
                                  </span>
                                </div>
                                <Badge
                                  variant={setup.confidence >= 70 ? 'default' : 'outline'}
                                  className={`text-xs ${setup.confidence >= 70 ? 'bg-green-600 hover:bg-green-700' : setup.confidence >= 60 ? 'border-amber-500/50 text-amber-400' : ''}`}
                                >
                                  {setup.confidence}%
                                </Badge>
                              </div>
                              <div className="grid grid-cols-3 gap-1 text-xs">
                                <div>
                                  <div className="text-muted-foreground">Entry</div>
                                  <div className="font-mono font-semibold text-blue-400 text-xs">{setup.entry_zone.split('–')[0]}</div>
                                </div>
                                <div>
                                  <div className="text-muted-foreground">Target</div>
                                  <div className="font-mono font-semibold text-green-400 text-xs">{setup.target.split('–')[0]}</div>
                                </div>
                                <div>
                                  <div className="text-muted-foreground">SL</div>
                                  <div className="font-mono font-semibold text-red-400 text-xs">{setup.stop_loss}</div>
                                </div>
                              </div>
                              <div className="mt-1.5 flex items-center gap-1">
                                <ChevronRight className="h-3 w-3 text-muted-foreground shrink-0" />
                                <p className="text-xs text-muted-foreground line-clamp-1">{setup.rationale}</p>
                              </div>
                              <div className="mt-1 flex items-center gap-1">
                                <Clock className="h-3 w-3 text-muted-foreground/70 shrink-0" />
                                <span className="text-xs text-muted-foreground/70">{setup.timing}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-4 text-sm text-muted-foreground">
                    Premarket data unavailable — backend may be offline.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Obsolete sections removed to make room for redesigned content */}
      </div>

      <Footer />
    </div>
  )
}
