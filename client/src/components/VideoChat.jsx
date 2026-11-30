/**
 * VideoChat – 1:1 anonymous video chat with WebRTC
 * Fast connect: media → warm WebRTC → signaling → match → instant SDP/ICE → video
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { countryToFlag } from '../utils/countryFlag';
import { VideoLogoPlaceholder, VideoWatermark } from './VideoPanelChrome';
import { CreatorProfilePopup } from './CreatorProfilePopup';
import { HellooooBrand } from './HellooooBrand';
import { AdSlot } from './AdSlot';
import { API_BASE } from '../config/apiBase';
import { nextMsgId } from '../utils/uniqueId';

import { useLatency } from '../hooks/useLatency';
import { useIceServers } from '../hooks/useIceServers';
import { CoinBadge } from './CoinBadge';
import { ReportSafetyModal } from './ReportSafetyModal';
import { ensureNotifyPermission, notifyIfBackground } from '../utils/browserNotify';
import { playConnectSound, playMessageSound, playDisconnectSound, playWaveSound, playMatch } from '../utils/sounds';
import { getPrefs } from '../utils/userPrefs';
import { SettingsPanel, SettingsGearButton } from './SettingsPanel';
import { mmDebug } from '../utils/mmDebug';
import { attachStreamToVideo, hasLiveRemoteVideo, hasPlayableVideo, mergeTrackIntoStream } from '../utils/webrtcMedia';
import { useYoutubeLive } from '../hooks/useYoutubeLive';
import { buildVideoChatLiveStream, releaseLiveStream } from '../utils/dualVideoCapture';
import { CreatorLiveModal } from './CreatorLiveModal';
import {
  bootVideoConstraints,
  QUALITY_LADDER,
  applySenderBitrate,
  scheduleQualityRamp,
  streamHasLiveTracks,
} from '../utils/webrtcQuality';
import { ChatInputWithEmoji } from './ChatInputWithEmoji';
import { spendCoins } from '../utils/spendCoins';
import { MmIcon } from './icons/MmIcon';
import { PHASE_2, PHASE_3_PRO, PHASE_4_UNIQUE } from '../constants/features';
import { useUniqueSession } from '../hooks/useUniqueSession';
import { useAdminMonitorFrames } from '../hooks/useAdminMonitorFrames';
import { useNetworkRecovery } from '../hooks/useNetworkRecovery';
import { useFaceBlurStream } from '../hooks/useFaceBlurStream';
import {
  AiStatusPill,
  CalmModeToggle,
  CoOpStreakBadge,
  ConsentSessionGate,
  DataSaverHud,
  LiveCaptionsBar,
  LiveCaptionsPanel,
  TrustScoreChip,
} from './unique/UniqueSessionUI';
import { MiniChatGamePanel } from './MiniChatGamePanel';
import {
  AudioOnlyFallback,
  ChatMatchStatus,
  ConnectionQualityBadge,
  CreatorVerifiedMark,
  CreatorVideoStats,
  DevicePickerSheet,
  FloatingVideoReactions,
  MatchConnectBar,
  StrangerRevealOverlay,
  TipCreatorModal,
  useChatSwipeCollapse,
  VideoMoreSheet,
  VideoReactionBar,
  VideoSessionBanners,
  VideoSearchingOverlay,
  VideoMatchmakingStage,
  VideoSessionPausedOverlay,
  VideoTimeBadge,
} from './VideoSessionUI';
import {
  MatchStatusLine, isMatchStatus, searchingMessage, connectedMessage,
} from './MatchStatusLine';
import { MatchSuspendedNotice } from './MatchSuspendedNotice';
import { SkipProSheet } from './SkipProSheet';
import { loadProMatchPrefs, saveProMatchPrefs } from '../utils/proMatchPrefs';
import { VideoWelcome } from './video/VideoWelcome';
import { useVideoPricing } from '../hooks/useVideoPricing';
import '../styles/video-overhaul.css';

function MessageSpark({ x, y }) {
  const [active, setActive] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setActive(false), 800);
    return () => clearTimeout(t);
  }, []);
  if (!active || (typeof window !== 'undefined' && window.innerWidth < 640)) return null;
  return (
    <div className="fixed pointer-events-none z-[3000]" style={{ left: x, top: y }}>
      {[...Array(6)].map((_, i) => (
        <div
          key={i}
          className="absolute w-1 h-1 bg-violet-400 rounded-full animate-spark"
          style={{
            '--tx': `${(Math.random() - 0.5) * 60}px`,
            '--ty': `${(Math.random() - 0.5) * 60}px`,
            animationDelay: `${i * 50}ms`
          }}
        />
      ))}
    </div>
  );
}

const AI_ICEBREAKERS = {
  general: [
    "What's the most surprising thing about your day so far?",
    "If you could have any superpower, what would it be?",
    "What's your favorite secret spot in your city?",
    "If you had to eat one meal for the rest of your life, what would it be?",
    "What's the best concert you've ever attended?"
  ],
  telugu: [
    "Which Telugu movie dialogue do you use most in real life?",
    "If you could be any character in a Rajamouli film, who would you be?",
    "What's your favorite place in Andhra or Telangana for a road trip?",
    "Do you prefer classical Telugu literature or modern films?",
    "What's the one thing everyone should experience in a Telugu wedding?"
  ],
  music: [
    "What's your favorite guilty pleasure song?",
    "If you could play any instrument perfectly overnight, which one would it be?",
    "What's the best soundtrack to a movie or game you've ever heard?",
    "Who is your all-time favorite musical artist?",
    "What's the most meaningful lyric you've ever heard?"
  ],
  gaming: [
    "What's the most immersive world you've ever explored in a game?",
    "If you could build your dream game, what would the genre be?",
    "What's the biggest 'clutch' moment you've ever had in a game?",
    "Gaming on a big TV or a small monitor? What's your choice?",
    "What's the first game that made you actually emotional?"
  ]
};

function VideoEl({ stream, muted = false, mirror = false, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return undefined;
    return attachStreamToVideo(el, stream);
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`w-full h-full object-cover -scale-x-100 ${className}`}
    />
  );
}

const EMOJIS_3D = [
  { char: '🔥', label: 'Fire', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.webp' },
  { char: '💎', label: 'Gem', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f48e/512.webp' },
  { char: '🚀', label: 'Rocket', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.webp' },
  { char: '✨', label: 'Sparkle', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.webp' },
  { char: '🎉', label: 'Party', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f389/512.webp' },
  { char: '❤️', label: 'Heart', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2764_fe0f/512.webp' },
  { char: '😂', label: 'Laugh', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f602/512.webp' },
  { char: '👑', label: 'Crown', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.webp' },
];

const MESSAGE_TTL_SEC = 60;

const VIDEO_FILTERS = [
  { id: 'none', label: 'Normal' },
  { id: 'grayscale(100%)', label: 'Noir (B&W)' },
  { id: 'sepia(80%)', label: 'Vintage (Sepia)' },
  { id: 'hue-rotate(90deg)', label: 'Alien (Hue)' },
  { id: 'invert(100%)', label: 'Negative' },
  { id: 'contrast(150%) brightness(120%)', label: 'Intense' },
];

function chatMessageCountry() {
  return null;
}

function useMessageTtl(m) {
  const [timeLeft, setTimeLeft] = useState(MESSAGE_TTL_SEC);

  useEffect(() => {
    if (m.system) return;
    const age = Math.floor((Date.now() - (m.ts || Date.now())) / 1000);
    const rem = Math.max(0, MESSAGE_TTL_SEC - age);
    setTimeLeft(rem);
    if (rem <= 0) return;
    const int = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(int);
  }, [m.ts, m.system]);

  return timeLeft;
}

function CreatorIntroChatCard() {
  return null;
}

function MobChatBubble({ m, isMe, myCountry, peerCountry, onViewCreator }) {
  const timeLeft = useMessageTtl(m);

  if (m.isIntro && m.creatorHandle) {
    return <CreatorIntroChatCard m={m} onViewCreator={onViewCreator} />;
  }

  if (isMatchStatus(m)) return <MatchStatusLine m={m} />;
  if (m.system) {
    return (
      <div className="flex justify-center my-2">
        <span className="text-[11px] text-white/35 font-medium">{m.text}</span>
      </div>
    );
  }
  if (m.type === 'voice' || m.media) {
    return <VanishingMessage m={m} isMe={isMe} country={chatMessageCountry(m, isMe, myCountry, peerCountry)} />;
  }
  if (timeLeft <= 0) return null;
  const time = m.ts
    ? new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '';
  const flag = countryToFlag(chatMessageCountry(m, isMe, myCountry, peerCountry));
  const ttlLabel = `${Math.floor(timeLeft / 60)}:${(timeLeft % 60).toString().padStart(2, '0')}`;
  return (
    <div className={`mm-mobile-bubble-row ${isMe ? 'mm-mobile-bubble-row--me' : ''}`}>
      {!isMe && flag && <span className="mm-chat-flag" title="Stranger's region">{flag}</span>}
      <div className={`mm-mobile-bubble ${isMe ? 'mm-mobile-bubble--me' : 'mm-mobile-bubble--them'}`}>
        <p className="mm-mobile-bubble__text">{m.text}</p>
        <span className="mm-mobile-bubble__meta">
          {isMe && flag && <span className="mm-chat-flag mm-chat-flag--inline" title="Your region">{flag}</span>}
          {time}
          <span className={`mm-desk-bubble__ttl ${timeLeft <= 10 ? 'mm-desk-bubble__ttl--warn' : ''}`}>{ttlLabel}</span>
          {isMe && <span className="mm-mobile-bubble__read" aria-hidden> ✓✓</span>}
        </span>
      </div>
    </div>
  );
}

function MobSignalBars({ quality }) {
  const level = quality === 'good' ? 4 : (quality === 'fair' || quality === 'ok') ? 3 : quality === 'poor' ? 1 : 0;
  const label = quality === 'good' ? 'Good connection' : (quality === 'fair' || quality === 'ok') ? 'Fair connection' : quality === 'poor' ? 'Weak connection' : 'Measuring connection';
  return (
    <div className={`mm-mobile-pip__signal hl-signal hl-signal--${level}`} role="img" aria-label={label} title={label}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={i <= level ? 'mm-mobile-pip__signal-bar mm-mobile-pip__signal-bar--on' : 'mm-mobile-pip__signal-bar'} />
      ))}
    </div>
  );
}

function DeskChatBubble({ m, isMe, myCountry, peerCountry, onViewCreator }) {
  const timeLeft = useMessageTtl(m);

  if (m.isIntro && m.creatorHandle) {
    return <CreatorIntroChatCard m={m} onViewCreator={onViewCreator} />;
  }

  if (isMatchStatus(m)) return <MatchStatusLine m={m} />;
  if (m.system) {
    return (
      <div className="flex justify-center my-2">
        <span className="text-[11px] text-white/35 font-medium">{m.text}</span>
      </div>
    );
  }
  if (m.type === 'voice' || m.media) {
    return <VanishingMessage m={m} isMe={isMe} country={chatMessageCountry(m, isMe, myCountry, peerCountry)} />;
  }
  if (timeLeft <= 0) return null;
  const time = m.ts
    ? new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '';
  const flag = countryToFlag(chatMessageCountry(m, isMe, myCountry, peerCountry));
  const ttlLabel = `${Math.floor(timeLeft / 60)}:${(timeLeft % 60).toString().padStart(2, '0')}`;
  return (
    <div className={`mm-desk-bubble-row ${isMe ? 'mm-desk-bubble-row--me' : ''}`}>
      {!isMe && flag && <span className="mm-chat-flag" title="Stranger's region">{flag}</span>}
      <div className={`mm-desk-bubble ${isMe ? 'mm-desk-bubble--me' : 'mm-desk-bubble--them'}`}>
        <p className="mm-desk-bubble__text">{m.text}</p>
        <span className="mm-desk-bubble__meta">
          {isMe && flag && <span className="mm-chat-flag mm-chat-flag--inline" title="Your region">{flag}</span>}
          {time}
          <span className={`mm-desk-bubble__ttl ${timeLeft <= 10 ? 'mm-desk-bubble__ttl--warn' : ''}`}>{ttlLabel}</span>
          {isMe && <span className="mm-desk-bubble__read" aria-hidden> ✓✓</span>}
        </span>
      </div>
    </div>
  );
}

function VanishingMessage({ m, isMe, country: countryCode }) {
  const timeLeft = useMessageTtl(m);

  if (!m.system && timeLeft <= 0) return null;

  if (m.system) {
    return (
      <div className="flex justify-center my-2">
        <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider bg-white/5 px-2 py-0.5 rounded shadow-sm">
          {m.text}
        </span>
      </div>
    );
  }

  const mStr = Math.floor(timeLeft / 60);
  const sStr = (timeLeft % 60).toString().padStart(2, '0');

  return (
    <div className={`flex ${isMe ? 'justify-end' : 'justify-start'} animate-fade-in`}>
      <div className={`relative max-w-[85%] px-3 py-2 rounded-lg text-sm flex flex-col gap-1 transition-all ${isMe ? 'bg-[#1a7f37] text-white rounded-tr-none' : 'bg-white/10 text-white/90 rounded-tl-none border border-white/5'}`}>
        <div className="flex flex-col gap-0.5 mb-1">
          <div className="flex items-center gap-1">
            {countryCode && (
              <span className="mm-chat-flag mm-chat-flag--inline text-sm leading-none" title="Region">{countryToFlag(countryCode)}</span>
            )}
            <span className={`text-[8px] font-black uppercase tracking-widest ${isMe ? 'text-violet-400' : 'text-white/40'}`}>
              {isMe ? 'You' : 'Stranger'}
            </span>
          </div>
        </div>
        {m.replyTo && (
          <div className="mb-2 p-2 rounded-md bg-black/20 border-l-2 border-violet-400 text-[10px] opacity-70 italic">
            <div className="font-bold not-italic mb-0.5">{m.replyTo.nickname}</div>
            {m.replyTo.text}
          </div>
        )}
        <div className="flex gap-2 items-end">
          {m.type === 'voice' ? (
            <audio controls src={m.audio || m.text} className="max-w-[200px] w-full" />
          ) : (
            <p className="break-words leading-relaxed whitespace-pre-wrap">{m.text}</p>
          )}
          <span className={`text-[9px] font-mono shrink-0 mb-0.5 ${timeLeft <= 10 ? 'text-amber-400 animate-pulse font-bold' : 'opacity-50'}`}>
            {mStr}:{sStr}
          </span>
        </div>
      </div>
    </div>
  );
}

function SafetyShield({ active = false, label = "SAFETY SCAN" }) {
  if (!active) return null;
  const isMob = typeof window !== 'undefined' && window.innerWidth < 640;
  return (
    <div className="absolute inset-0 z-20 pointer-events-none flex flex-col items-center justify-center bg-black/20 backdrop-blur-sm">
      {!isMob && <div className="absolute inset-0 bg-gradient-to-b from-violet-500/10 via-transparent to-violet-500/10 animate-scan-line pointer-events-none" />}
      <div className="flex flex-col items-center gap-3 animate-pulse-slow">
        <div className="w-16 h-16 rounded-full border-2 border-violet-500/50 flex items-center justify-center shadow-[0_0_20px_rgba(184,151,255,0.3)] bg-violet-950/40">
          <svg className="w-8 h-8 text-violet-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
        </div>
        <span className="text-[10px] font-black tracking-[0.3em] text-violet-400 uppercase drop-shadow-[0_0_8px_rgba(184,151,255,0.8)]">{label}</span>
      </div>
    </div>
  );
}

function SecurityShield() {
  return (
    <div className="absolute top-4 right-4 z-[100] group cursor-pointer pointer-events-auto">
      <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 backdrop-blur-md flex items-center justify-center text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.2)] hover:bg-emerald-500 hover:text-black transition-all">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
      </div>
      <div className="absolute top-10 right-0 w-48 p-3 rounded-2xl bg-realm-surface/95 border border-violet-500/15 backdrop-blur-3xl text-[9px] font-black uppercase tracking-widest text-emerald-400 opacity-0 group-hover:opacity-100 transition-all pointer-events-none shadow-2xl shadow-violet-950/20">
        <div className="flex items-center gap-2 mb-1">
          <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span>AES-256 P2P Active</span>
        </div>
        <p className="text-white/40 leading-relaxed font-bold">Encrypted directly between devices. No intermediate server decryption possible.</p>
      </div>
    </div>
  );
}

function RecordingIndicator() {
  return (
    <div className="absolute top-4 left-4 z-[100] flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-600/20 border border-rose-500/30 backdrop-blur-md animate-pulse pointer-events-none">
      <div className="w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_#FF5E5B]" />
      <span className="text-[9px] font-black uppercase tracking-[0.2em] text-rose-400">Recording Session</span>
    </div>
  );
}

export default function VideoChat({ socket, connected, country, onlineCount, interest = 'general', nickname = 'Anonymous', isCreator = false, adsEnabled = false, adScripts = {}, onBack, onJoined, onFindNewPartner, coinState, registered = false, currentActiveSeconds = 0, conversationMode = 'free', topicContract = 'chill', calmMode: calmModeProp = false, isPro = false, subscription = null }) {
  const [coins, setCoins] = useState(coinState?.balance || 0);
  const [showProfileHandle, setShowProfileHandle] = useState(null);

  useEffect(() => {
    if (coinState?.balance !== undefined) setCoins(coinState.balance);
  }, [coinState?.balance]);
  const { balance, streak, canClaim, nextClaim, claimCoins, history, addHistory } = coinState || {};
  const { iceServers } = useIceServers(country || '');
  const [messages, setMessages] = useState([]);
  const [sparks, setSparks] = useState([]);
  const [input, setInput] = useState('');
  const [roomId, setRoomId] = useState(null);
  const [peer, setPeer] = useState(null);
  const [status, setStatus] = useState('idle');
  const [connectPhase, setConnectPhase] = useState('boot');
  const [replyingTo, setReplyingTo] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [strangerCameraOff, setStrangerCameraOff] = useState(false);
  const [mutedStranger, setMutedStranger] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [localMirrored, setLocalMirrored] = useState(true);
  const [lowBandwidth, setLowBandwidth] = useState(false);
  const [localStream, setLocalStream] = useState(null);
  const [faceBlur, setFaceBlur] = useState(() => {
    try { return localStorage.getItem('mm_face_blur') === '1'; } catch { return false; }
  });

  const mirrorForFaceBlur = (typeof window !== 'undefined' && window.innerWidth < 640)
    ? facingMode === 'user'
    : localMirrored;

  const {
    publishStream: faceBlurStream,
    loading: faceBlurLoading,
    error: faceBlurError,
  } = useFaceBlurStream(localStream, { enabled: faceBlur, mirror: mirrorForFaceBlur });

  const localPreviewStream = faceBlurStream || localStream;
  const latency = useLatency(); // coarse fallback only until real RTC stats arrive
  const [rtcLatency, setRtcLatency] = useState(null); // real RTT (ms) from RTCPeerConnection.getStats()
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [isTranslatorActive, setIsTranslatorActive] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [active3dEmoji, setActive3dEmoji] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const isRecordingRef = useRef(false);
  const recorderRef = useRef(null);
  const liveCompositeRef = useRef(null);
  const [showLiveModal, setShowLiveModal] = useState(false);
  const chunksRef = useRef([]);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [audioOnly, setAudioOnly] = useState(false);
  const [micBlocked, setMicBlocked] = useState(false);
  const [toast, setToast] = useState(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [autoBandwidth, setAutoBandwidth] = useState(true);
  const [videoDevices, setVideoDevices] = useState([]);
  const [audioDevices, setAudioDevices] = useState([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState(
    () => (typeof window !== 'undefined' ? window.localStorage.getItem('mm_videoDeviceId') : null)
  );
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState(
    () => (typeof window !== 'undefined' ? window.localStorage.getItem('mm_audioDeviceId') : null)
  );
  const [remoteVolume, setRemoteVolume] = useState(1);
  const [connectedSecs, setConnectedSecs] = useState(0);
  const connectedSecsRef = useRef(0);
  const [p2pHealth, setP2pHealth] = useState('good');
  const healthTimerRef = useRef(null);
  const tabHiddenAtRef = useRef(null);
  const [showWave, setShowWave] = useState(false);
  const [moodEmoji, setMoodEmoji] = useState(null);
  const [showInterestCard, setShowInterestCard] = useState(false);
  const [goodVibesSent, setGoodVibesSent] = useState(false);
  const [goodVibesMatch, setGoodVibesMatch] = useState(false);
  const [aiSummary, setAiSummary] = useState(null);
  const [showSummary, setShowSummary] = useState(false);
  const [strangerTyping, setStrangerTyping] = useState(false);
  const [showChat, setShowChat] = useState(true);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [activeFilter, setActiveFilter] = useState('none');
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [showCoinHistory, setShowCoinHistory] = useState(false);
  const [filterTimer, setFilterTimer] = useState(0);
  const [showDeductionAnim, setShowDeductionAnim] = useState(false);
  const [deductionValue, setDeductionValue] = useState(0);
  const [strangerFilter, setStrangerFilter] = useState('none');
  const [strangerBlur, setStrangerBlur] = useState(false);
  const [isModerating, setIsModerating] = useState(false);
  const filterIntervalRef = useRef(null);
  const [myCountry, setMyCountry] = useState(country);
  const [partnerLeft, setPartnerLeft] = useState(false);
  const [interestTags, setInterestTags] = useState(['social', 'fun', 'music', 'gaming']);
  const [selectedInterests, setSelectedInterests] = useState([]);
  const [sharedInterests, setSharedInterests] = useState([]);
  const [matchMode, setMatchMode] = useState(() => {
    try { return localStorage.getItem('mm_video_match_mode') === 'anyone' ? 'anyone' : 'smart'; } catch { return 'smart'; }
  });
  const [regionMode, setRegionMode] = useState(() => {
    const prefs = loadProMatchPrefs();
    return prefs.matchCountryOnly ? 'country' : prefs.matchRegionOnly ? 'region' : 'any';
  });
  const changeMatchMode = useCallback((mode) => {
    setMatchMode(mode);
    try { localStorage.setItem('mm_video_match_mode', mode); } catch { /* ignore */ }
  }, []);
  const changeRegionMode = useCallback((mode) => {
    setRegionMode(mode);
    const prefs = loadProMatchPrefs();
    saveProMatchPrefs({ ...prefs, matchCountryOnly: mode === 'country', matchRegionOnly: mode === 'region' });
  }, []);
  const videoPricing = useVideoPricing();
  const [videoSession, setVideoSession] = useState(null);
  const [sessionPaused, setSessionPaused] = useState(false);
  const [connectInvite, setConnectInvite] = useState(null);
  const [connectStatus, setConnectStatus] = useState('');
  const [needCoins, setNeedCoins] = useState(null);
  const [creatorStats, setCreatorStats] = useState(null);
  const connTimerRef = useRef(null);
  const typingTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const userLeftTimerRef = useRef(null);
  const partnerLeftTimerRef = useRef(null);
  const remoteStageRef = useRef(null);
  const pcRef = useRef(null);
  const roomIdRef = useRef(null);

  const youtubeLive = useYoutubeLive({
    socket,
    enabled: isCreator,
    roomId: roomIdRef.current || roomId,
    onStop: () => {
      if (liveCompositeRef.current) {
        releaseLiveStream(liveCompositeRef.current);
        liveCompositeRef.current = null;
      }
    },
  });
  const firstSocketConnectRef = useRef(true);
  const isMounted = useRef(true);
  const statusRef = useRef(status);
  /* The status effect keys off `status` alone; reading the country through a
     ref keeps the peer out of its dependency list, so a late-arriving country
     cannot re-fire the connect sound and the moderation banner. */
  const peerCountryRef = useRef('');
  const throttleTimerRef = useRef(null);
  /* Set when the server pauses matching for this device after reports. */
  const [suspension, setSuspension] = useState(null);
  const suspensionRef = useRef(null);

  useEffect(() => {
    peerCountryRef.current = peer?.country || '';
  }, [peer?.country]);

  useEffect(() => { suspensionRef.current = suspension; }, [suspension]);

  /* Clear the pause the moment it expires, so the person is not stuck looking
     at a stale notice waiting for a page reload. */
  useEffect(() => {
    if (!suspension) return undefined;
    const ms = suspension.until - Date.now();
    if (ms <= 0) { setSuspension(null); return undefined; }
    const t = setTimeout(() => setSuspension(null), ms + 250);
    return () => clearTimeout(t);
  }, [suspension]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const localVideoRef = useRef(null);
  const localVideoSplitRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const peerConnectionsRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const pendingOfferRef = useRef(null);
  const pendingAnswerRef = useRef(null);
  const negotiationRetryRef = useRef(null);
  // How many ICE restarts we've tried for the current peer. The 2nd+ attempt
  // escalates to relay-only (TURN), which is what rescues symmetric-NAT peers
  // that would otherwise sit on a black "connecting" screen forever.
  const iceRetryCountRef = useRef(0);
  const findPartnerEmittedRef = useRef(false);
  const proMatchOptsRef = useRef({});
  const [showSkipSheet, setShowSkipSheet] = useState(false);
  const warmPcRef = useRef(null);
  /** Outbound trickle ICE buffered until roomId is known */
  const pendingOutIceRef = useRef(new Map()); // remoteId -> RTCIceCandidateInit[]
  const qualityRampCleanupRef = useRef(null);
  const peerInfoRef = useRef(new Map());
  const chatEndRef = useRef(null);
  const chatPanelRef = useRef(null);
  const fileInputRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    isMounted.current = true;
    setConnectPhase('boot');
    return () => { isMounted.current = false; };
  }, []);

  const disposeWarmPc = useCallback(() => {
    const pc = warmPcRef.current;
    if (!pc) return;
    try {
      pc.onicecandidate = null;
      pc.close();
    } catch { /* ignore */ }
    warmPcRef.current = null;
  }, []);

  const emitWebRtcSignal = useCallback((remoteId, type, signal) => {
    const rid = roomIdRef.current;
    if (!socket || !rid || !remoteId) return;
    socket.emit('webrtc-signal', { roomId: rid, targetSocketId: remoteId, type, signal });
  }, [socket]);

  /** Trickle ICE: send immediately when room is ready; otherwise buffer. */
  const emitIceCandidate = useCallback((remoteId, candidate) => {
    if (!socket || !remoteId) return;
    const rid = roomIdRef.current;
    if (!rid) {
      const q = pendingOutIceRef.current.get(remoteId) || [];
      q.push(candidate);
      pendingOutIceRef.current.set(remoteId, q);
      return;
    }
    socket.emit('webrtc-signal', {
      roomId: rid,
      targetSocketId: remoteId,
      type: 'ice-candidate',
      signal: candidate,
    });
  }, [socket]);

  const flushPendingOutIce = useCallback((remoteId) => {
    if (!socket || !remoteId || !roomIdRef.current) return;
    const q = pendingOutIceRef.current.get(remoteId) || [];
    pendingOutIceRef.current.delete(remoteId);
    for (const candidate of q) {
      socket.emit('webrtc-signal', {
        roomId: roomIdRef.current,
        targetSocketId: remoteId,
        type: 'ice-candidate',
        signal: candidate,
      });
    }
  }, [socket]);

  const bindLocalVideo = useCallback((el) => {
    if (localVideoRef.current && localVideoRef.current !== el) attachStreamToVideo(localVideoRef.current, null);
    localVideoRef.current = el;
    if (el && localPreviewStream) {
      attachStreamToVideo(el, localPreviewStream);
    }
  }, [localPreviewStream]);

  const bindLocalSplitVideo = useCallback((el) => {
    if (localVideoSplitRef.current && localVideoSplitRef.current !== el) attachStreamToVideo(localVideoSplitRef.current, null);
    localVideoSplitRef.current = el;
    if (el && localPreviewStream) {
      attachStreamToVideo(el, localPreviewStream);
    }
  }, [localPreviewStream]);

  useAdminMonitorFrames(socket, {
    active: status === 'connected' && !!roomId,
    roomId,
    mode: 'video',
    localVideoRef,
  });

  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 640 : false);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);


  const isConnected = !!peer && !!roomId;

  // Real RTT from the active RTCPeerConnection (mirrors GroupVideoRoom's getStats loop)
  useEffect(() => {
    if (!isConnected || !peer?.socketId) {
      setRtcLatency(null);
      return;
    }
    let cancelled = false;
    const measure = async () => {
      const pc = peerConnectionsRef.current.get(peer.socketId) || pcRef.current;
      if (!pc || pc.signalingState === 'closed') return;
      try {
        const stats = await pc.getStats();
        let rtt = null;
        for (const r of stats.values()) {
          if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.currentRoundTripTime ?? r.roundTripTime) != null) {
            const v = (r.currentRoundTripTime ?? r.roundTripTime) * 1000;
            if (rtt == null || v < rtt) rtt = v;
          }
        }
        if (!cancelled && rtt != null) setRtcLatency(Math.round(rtt));
      } catch { /* keep last reading */ }
    };
    measure();
    const interval = setInterval(measure, 3000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [isConnected, peer?.socketId]);

  const effectiveLatency = rtcLatency ?? latency;

  const connectionQuality = effectiveLatency == null
    ? 'unknown'
    : effectiveLatency < 120
      ? 'good'
      : effectiveLatency < 260
        ? 'ok'
        : 'poor';

  useChatSwipeCollapse(chatPanelRef, () => isMobile && setChatCollapsed(true));

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const el = document.getElementById('video-chat-messages');
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (showChat && !chatCollapsed) setChatUnread(0);
  }, [showChat, chatCollapsed]);

  const cyclePipCorner = () => {
    const pos = ['tr', 'tl', 'bl', 'br'];
    setPipPos(pos[(pos.indexOf(pipPos) + 1) % pos.length]);
  };

  const cyclePipSize = () => {
    setPipSize((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'));
  };

  const cycleBandwidth = () => {
    if (autoBandwidth) {
      setAutoBandwidth(false);
      setLowBandwidth(true);
    } else if (lowBandwidth) {
      setLowBandwidth(false);
    } else {
      setAutoBandwidth(true);
    }
  };

  const generateAiSpark = async (presetText, sendNow) => {
    if (isAiGenerating) return;
    setIsAiGenerating(true);
    try {
      if (presetText) {
        setInput(presetText);
        if (sendNow) {
          const t = presetText.trim();
          if (t && socket && roomIdRef.current) {
            socket.emit('send-message', { roomId: roomIdRef.current, text: t });
          }
        }
        return;
      }
      const res = await fetch(`${API_BASE}/api/ai/spark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interest: selectedInterests.join(',') || interest || 'general' }),
      });
      if (res.ok) {
        const data = await res.json();
        setInput(data.spark || '');
      }
    } catch { /* ignore */ } finally {
      setIsAiGenerating(false);
    }
  };

  const sendVideoReaction = (emoji) => {
    if (!socket || !roomIdRef.current) return;
    socket.emit('room-reaction', { roomId: roomIdRef.current, emoji });
    const id = Math.random().toString(36).slice(2, 9);
    setLocalReactions((prev) => [...prev.slice(-12), { id, emoji, x: 15 + Math.random() * 70, y: 55 + Math.random() * 25 }]);
    setTimeout(() => setLocalReactions((prev) => prev.filter((r) => r.id !== id)), 3500);
  };

  const startScreenShare = async () => {
    if (isScreenSharing) {
      setIsScreenSharing(false);
      await retryMediaLocal();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = stream.getVideoTracks()[0];
      peerConnectionsRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(track);
      });
      setIsScreenSharing(true);
      track.onended = () => {
        setIsScreenSharing(false);
        retryMediaLocal();
      };
      setToast('Screen sharing active');
    } catch {
      setToast('Could not share screen');
    }
  };

  const sendTip = (amount) => {
    if (!socket || !roomIdRef.current || !peer?.socketId || balance < amount) return;
    socket.emit('tip-creator', { roomId: roomIdRef.current, targetSocketId: peer.socketId, amount });
    setToast(`Sent ${amount} coins to ${peer.nickname || 'creator'}!`);
  };

  const dismissSafetyNudge = () => {
    sessionStorage.setItem('mm_video_safety_seen', '1');
    setShowSafetyNudge(false);
  };

  const revealStranger = () => {
    setStrangerBlur(false);
    setShowStrangerReveal(false);
  };

  const emitRecordingStatus = (recording) => {
    if (socket && roomIdRef.current) {
      socket.emit('peer-recording-status', { roomId: roomIdRef.current, recording });
    }
  };

  const saveHighlightClip = () => {
    if (!localStream || !peer?.stream) return;
    setToast('Recording 30s highlight…');
    startRecording();
    setTimeout(() => stopRecording(), 30000);
  };

  const [pipPos, setPipPos] = useState('tr');
  const [pipSize, setPipSize] = useState('md');
  const [pipHidden, setPipHidden] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showDevicePicker, setShowDevicePicker] = useState(false);
  const [showTipModal, setShowTipModal] = useState(false);
  const [showStayConnected, setShowStayConnected] = useState(false);
  const [localReactions, setLocalReactions] = useState([]);
  const [peerRecording, setPeerRecording] = useState(false);
  const [autoStrangerBlur, setAutoStrangerBlur] = useState(() => localStorage.getItem('mm_auto_stranger_blur') !== '0');
  const [showStrangerReveal, setShowStrangerReveal] = useState(false);
  const [showSafetyNudge, setShowSafetyNudge] = useState(() => !sessionStorage.getItem('mm_video_safety_seen'));
  const [chatUnread, setChatUnread] = useState(0);
  const [ultraLow, setUltraLow] = useState(false);
  const [calmMode, setCalmMode] = useState(calmModeProp);

  const unique = useUniqueSession({
    socket,
    roomId,
    status,
    messages,
    interest,
    conversationMode,
    topicContract,
    calmMode,
    autoConsent: false,
  });

  useEffect(() => {
    if (unique.consentComplete) {
      setStrangerBlur(false);
      setShowStrangerReveal(false);
    }
  }, [unique.consentComplete]);

  const desktopLayout = !isMobile;
  const [deskLayoutMode, setDeskLayoutMode] = useState(() => {
    try {
      const saved = localStorage.getItem('mm_video_desk_layout');
      if (saved === 'sidebar' || saved === 'horizontal') return saved;
      // New default: videos stacked on the left, chat on the right (laptop+).
      return typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'sidebar' : 'horizontal';
    } catch {
      return 'horizontal';
    }
  });
  const isSidebarDesk = deskLayoutMode === 'sidebar';

  const setDeskLayout = (mode) => {
    setDeskLayoutMode(mode);
    try {
      localStorage.setItem('mm_video_desk_layout', mode);
    } catch { /* ignore */ }
  };

  // Re-bind local camera after layout swap so the panel never goes black
  useEffect(() => {
    if (!desktopLayout) return;
    const el = localVideoRef.current;
    const stream = localStreamRef.current;
    if (el && stream) return attachStreamToVideo(el, localPreviewStream || stream);
  }, [deskLayoutMode, desktopLayout, localPreviewStream]);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(toastTimerRef.current);
  }, [toast]);

  useEffect(() => {
    if (status === 'connected') {
      setConnectedSecs(0);
      connTimerRef.current = setInterval(() => setConnectedSecs(s => s + 1), 1000);
    } else {
      clearInterval(connTimerRef.current);
    }
    return () => clearInterval(connTimerRef.current);
  }, [status]);

  useEffect(() => {
    connectedSecsRef.current = connectedSecs;
  }, [connectedSecs]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        if (status === 'connected') tabHiddenAtRef.current = Date.now();
      } else {
        const t = tabHiddenAtRef.current;
        tabHiddenAtRef.current = null;
        if (t && status === 'connected' && Date.now() - t > 45000) {
          setToast('Welcome back — your anonymous session is still active.');
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [status]);

  const formatTimer = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const formatTimerLong = (s) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    const last = messages.filter(m => !m.system && !m.fromSelf && (m.socketId !== (socket?.id))).slice(-1)[0];
    if (!last?.text) return;
    const t = last.text.toLowerCase();
    if (/lol|haha|😂|😄|funny|lmao/.test(t)) setMoodEmoji('😂');
    else if (/wow|amazing|omg|whoa|really/.test(t)) setMoodEmoji('😮');
    else if (/hmm|think|maybe|wonder|idk/.test(t)) setMoodEmoji('🤔');
    else if (/great|nice|good|cool|love|awesome/.test(t)) setMoodEmoji('😊');
    else setMoodEmoji(null);
  }, [messages]);

  useEffect(() => {
    if (!socket) return;
    const onWave = () => { setShowWave(true); setTimeout(() => setShowWave(false), 2800); playWaveSound(); };
    const onGoodVibesMatch = () => {
      setGoodVibesMatch(true);
      setShowStayConnected(true);
      setToast('🤝 Both of you gave Good Vibes! Great conversation!');
      playConnectSound();
    };
    const onContentFlagged = (data) => setToast(`⚠️ ${data.message}`);

    /* Matching paused after reports. Stop the search loop and say why —
       silently sitting on "finding a stranger" forever is the worst possible
       way to communicate a suspension. */
    const onSuspended = (data) => {
      findPartnerEmittedRef.current = true;   // don't re-queue behind their back
      setStatus('idle');
      setConnectPhase('boot');
      setSuspension({
        until: Date.now() + (Number(data?.secondsLeft) || 0) * 1000,
        strikes: Number(data?.strikes) || 0,
        message: data?.message || 'Matching is paused on this device.',
      });
    };
    const onSuspensionLifted = () => setSuspension(null);

    /* Throttled: keep the search state but back off, rather than spinning. */
    const onThrottled = (data) => {
      findPartnerEmittedRef.current = true;
      setToast(data?.message || 'Slow down a moment.');
      const wait = Math.min(30000, Number(data?.retryAfterMs) || 10000);
      throttleTimerRef.current = setTimeout(() => {
        findPartnerEmittedRef.current = false;
      }, wait);
    };
    const onTyping = ({ isTyping }) => {
      setStrangerTyping(isTyping);
      if (isTyping) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(() => setStrangerTyping(false), 3000);
      }
    };
    socket.on('wave-reaction', onWave);
    socket.on('good-vibes-match', onGoodVibesMatch);
    socket.on('content-flagged', onContentFlagged);
    socket.on('match-suspended', onSuspended);
    socket.on('match-suspension-lifted', onSuspensionLifted);
    socket.on('find-throttled', onThrottled);
    socket.on('stranger-typing', onTyping);
    return () => {
      clearTimeout(throttleTimerRef.current);
      socket.off('match-suspended', onSuspended);
      socket.off('match-suspension-lifted', onSuspensionLifted);
      socket.off('find-throttled', onThrottled);
      socket.off('wave-reaction', onWave);
      socket.off('good-vibes-match', onGoodVibesMatch);
      socket.off('content-flagged', onContentFlagged);
      socket.off('stranger-typing', onTyping);
    };
  }, [socket]);

  const sendWave = () => {
    if (socket && roomIdRef.current) {
      socket.emit('send-wave', { roomId: roomIdRef.current });
      setShowWave(true);
      setTimeout(() => setShowWave(false), 2800);
    }
  };

  const sendGoodVibes = () => {
    if (socket && roomIdRef.current) {
      socket.emit('send-good-vibes', { roomId: roomIdRef.current });
      setGoodVibesSent(true);
      setToast('🤝 Good Vibes sent! Waiting for the other person...');
    }
  };

  const generateAiSummary = async (msgs) => {
    if (!msgs || msgs.length < 3) return;
    try {
      const res = await fetch(`${API_BASE}/api/ai/spark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interest: 'Summarize this anonymous conversation in 2 fun bullet points (no names, no personal info): ' + msgs.filter(m => !m.system).map(m => m.text).join(' | ') })
      });
      if (res.ok) {
        const data = await res.json();
        setAiSummary(data.spark);
        setShowSummary(true);
      }
    } catch (e) { }
  };

  useEffect(() => {
    // Acquire camera/mic once on enter. Do NOT depend on selectedAudioDeviceId /
    // facingMode — auto device enumeration + Strict Mode remounts were stopping
    // live tracks (black "You" pane) and stalling find-partner at "Signaling".
    let cancelled = false;
    let acquired = null;

    (async () => {
      try {
        const baseConstraints = bootVideoConstraints(facingMode, null);
        let s = null;
        try {
          s = await navigator.mediaDevices.getUserMedia(baseConstraints);
        } catch (e) {
          try {
            s = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: facingMode } },
              audio: true
            });
          } catch (e2) {
            s = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (!cancelled) {
              setAudioOnly(true);
              setCameraOff(true);
              setToast('🎙️ Camera unavailable — matching in audio-only mode');
            }
          }
        }
        acquired = s;
        if (cancelled) {
          s.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
          return;
        }
        localStreamRef.current = s;
        setLocalStream(s);
        findPartnerEmittedRef.current = false;
        if (!s.getVideoTracks().length) {
          setAudioOnly(true);
          setCameraOff(true);
        } else {
          setAudioOnly(false);
        }
        setMicBlocked(false);
        setCameraError(null);
        if (localVideoRef.current) attachStreamToVideo(localVideoRef.current, s);
        setConnectPhase((p) => (['boot', 'media'].includes(p) ? 'webrtc' : p));
      } catch (err) {
        mmDebug('camera.error', err);
        if (cancelled) return;
        setAudioOnly(false);
        setCameraError('We could not access your camera or microphone. Please allow permissions and try again.');
        setConnectPhase('media');
      }
    })();

    return () => {
      cancelled = true;
      const toStop = acquired || localStreamRef.current;
      if (toStop) {
        toStop.getTracks().forEach((t) => {
          try { t.stop(); t.enabled = false; } catch { /* ignore */ }
        });
      }
      if (localStreamRef.current === toStop || localStreamRef.current === acquired) {
        localStreamRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only; flip/retry use dedicated handlers
  }, []);

  // Pre-warm WebRTC + ICE gathering while waiting for a match (faster SDP on partner-found).
  useEffect(() => {
    if (status !== 'searching' && status !== 'idle') {
      disposeWarmPc();
      return undefined;
    }
    if (!streamHasLiveTracks(localStreamRef.current) || !iceServers?.length) return undefined;
    if (warmPcRef.current && warmPcRef.current.connectionState !== 'closed') return undefined;

    const stream = localStreamRef.current;
    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 10,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
      iceTransportPolicy: 'all',
    });
    stream.getTracks().forEach((t) => {
      try { pc.addTrack(t, stream); } catch { /* ignore */ }
    });
    pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true })
      .then((offer) => pc.setLocalDescription(offer))
      .catch(() => { /* warm-up is best-effort */ });
    warmPcRef.current = pc;
    setConnectPhase((p) => (['boot', 'media'].includes(p) ? 'webrtc' : p));

    return () => {
      if (statusRef.current !== 'searching' && statusRef.current !== 'idle') {
        disposeWarmPc();
      }
    };
  }, [status, localStream, iceServers, disposeWarmPc]);

  useEffect(() => {
    if (connected) {
      setConnectPhase((p) => (['boot', 'media', 'webrtc'].includes(p) ? 'signaling' : p));
    }
  }, [connected]);

  useEffect(() => {
    if (status === 'connected' && hasLiveRemoteVideo(peer?.stream)) {
      setConnectPhase('video');
    }
  }, [status, peer?.stream]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;

    const loadDevices = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videos = devices.filter((d) => d.kind === 'videoinput');
        const audios = devices.filter((d) => d.kind === 'audioinput');

        setVideoDevices(videos);
        setAudioDevices(audios);

        // Store preferred ids without remounting getUserMedia
        if (!selectedVideoDeviceId && videos[0]?.deviceId) {
          setSelectedVideoDeviceId(videos[0].deviceId);
        }
        if (!selectedAudioDeviceId && audios[0]?.deviceId) {
          setSelectedAudioDeviceId(audios[0].deviceId);
        }
      } catch (e) {
        mmDebug('enumerateDevices', e);
      }
    };

    loadDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', loadDevices);
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', loadDevices);
  }, [selectedVideoDeviceId, selectedAudioDeviceId]);

  useEffect(() => {
    const stream = localPreviewStream;
    if (!stream) return;
    const vt = stream.getVideoTracks()[0];
    const at = stream.getAudioTracks()[0];

    peerConnectionsRef.current.forEach((pc) => {
      if (pc.signalingState === 'closed') return;
      const senders = pc.getSenders();
      const vs = senders.find((s) => s.track?.kind === 'video');
      const as = senders.find((s) => s.track?.kind === 'audio');

      if (!vs && vt) {
        try { pc.addTrack(vt, stream); } catch { /* already negotiating */ }
      } else if (vs && vt) {
        vs.replaceTrack(vt).catch(() => { });
      }
      if (!as && at) {
        try { pc.addTrack(at, stream); } catch { /* ignore */ }
      } else if (as && at) {
        as.replaceTrack(at).catch(() => { });
      }
    });
  }, [localPreviewStream]);

  useEffect(() => {
    if (!localStream) return;
    const vt = localStream.getVideoTracks()[0];
    if (!vt) return;
    // Only force-down when network is bad; upward ramp is handled by scheduleQualityRamp
    if (lowBandwidth || (autoBandwidth && effectiveLatency != null && effectiveLatency > 260)) {
      const q = QUALITY_LADDER.low;
      vt.applyConstraints({
        width: { ideal: q.width },
        height: { ideal: q.height },
        frameRate: { ideal: q.frameRate },
      }).catch(() => { });
      peerConnectionsRef.current.forEach((pc) => {
        applySenderBitrate(pc, q.maxBitrate);
      });
    }
  }, [lowBandwidth, autoBandwidth, effectiveLatency, localStream]);

  useEffect(() => {
    const cleanups = [];
    if (localVideoRef.current && localPreviewStream) {
      cleanups.push(attachStreamToVideo(localVideoRef.current, localPreviewStream));
    }
    if (localVideoSplitRef.current && localPreviewStream) {
      cleanups.push(attachStreamToVideo(localVideoSplitRef.current, localPreviewStream));
    }
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [localPreviewStream, status, chatCollapsed]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el || !peer?.stream) return undefined;
    el.volume = remoteVolume;
    return attachStreamToVideo(el, peer.stream);
  }, [peer?.stream, remoteVolume]);

  const hardClosePeer = useCallback((remoteId) => {
    const closeOne = (id, pc) => {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.getReceivers?.().forEach((r) => {
          try { r.track?.stop(); } catch { /* ignore */ }
        });
        pc.getSenders?.().forEach((s) => {
          try { s.replaceTrack?.(null); } catch { /* ignore */ }
        });
        pc.close();
      } catch { /* ignore */ }
      peerConnectionsRef.current.delete(id);
      pendingCandidatesRef.current.delete(id);
    };
    if (remoteId) {
      const pc = peerConnectionsRef.current.get(remoteId);
      if (pc) closeOne(remoteId, pc);
    } else {
      peerConnectionsRef.current.forEach((pc, id) => closeOne(id, pc));
      peerConnectionsRef.current.clear();
    }
    if (remoteVideoRef.current) {
      try { remoteVideoRef.current.srcObject = null; } catch { /* ignore */ }
    }
    if (pcRef.current && (!remoteId || peerConnectionsRef.current.size === 0)) {
      pcRef.current = null;
    }
  }, []);

  const clearRoom = useCallback(() => {
    if (healthTimerRef.current) clearTimeout(healthTimerRef.current);
    disposeWarmPc();
    hardClosePeer();
    pendingCandidatesRef.current.clear();
    pendingOfferRef.current = null;
    pendingAnswerRef.current = null;
    findPartnerEmittedRef.current = false;
    if (negotiationRetryRef.current) {
      clearTimeout(negotiationRetryRef.current);
      negotiationRetryRef.current = null;
    }
    peerInfoRef.current.clear();
    iceRetryCountRef.current = 0;
    setPeer((prev) => {
      if (prev?.stream) {
        prev.stream.getTracks().forEach((t) => {
          try { t.stop(); t.enabled = false; } catch { /* ignore */ }
        });
      }
      return null;
    });
    setRoomId(null);
    setSharedInterests([]);
    setVideoSession(null);
    setSessionPaused(false);
    setConnectInvite(null);
    setConnectStatus('');
    setMessages([]);
    roomIdRef.current = null;
    pendingOutIceRef.current.clear();
    if (qualityRampCleanupRef.current) {
      qualityRampCleanupRef.current();
      qualityRampCleanupRef.current = null;
    }
    setP2pHealth('good');
  }, [hardClosePeer, disposeWarmPc]);

  const releaseAllMedia = useCallback(() => {
    const stopStream = (stream) => {
      if (!stream) return;
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
          t.enabled = false;
        } catch { /* ignore */ }
      });
    };
    stopStream(localStreamRef.current);
    localStreamRef.current = null;
    setLocalStream(null);
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    peerConnectionsRef.current.forEach((pc) => {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.close();
      } catch { /* ignore */ }
    });
    peerConnectionsRef.current.clear();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop(); } catch { /* ignore */ }
    }
    if (youtubeLive.isLive) youtubeLive.stopLive();
    setIsScreenSharing(false);
  }, [youtubeLive]);

  const handleStart = () => {
    if (!socket || !connected) return;
    // Don't let Start spin against a server that will refuse the search.
    if (suspension && Date.now() < suspension.until) return;
    if (getPrefs().notifyBrowser) void ensureNotifyPermission();
    clearRoom();
    findPartnerEmittedRef.current = false;
    // Stop releases the camera; bring it back before re-entering the queue.
    if (!streamHasLiveTracks(localStreamRef.current)) void retryMediaLocal({ quiet: true });
    setConnectPhase(localStreamRef.current ? 'webrtc' : 'media');
    setStatus('searching');
  };

  const saveSessionVibe = useCallback(async () => {
    if (connectedSecsRef.current < 20) return;
    try {
      const res = await fetch(`${API_BASE}/api/vibe/session-summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ topics: selectedInterests, durationSec: connectedSecsRef.current }),
      });
      const data = await res.json();
      if (data?.summary) {
        await fetch(`${API_BASE}/api/vibe/save`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ tags: String(data.summary).split(/\s+/).filter(Boolean).slice(0, 6) }),
        });
      }
    } catch { /* offline */ }
  }, [selectedInterests]);

  const executeSkip = useCallback((opts = {}) => {
    if (suspensionRef.current && Date.now() < suspensionRef.current.until) return;
    proMatchOptsRef.current = opts;
    if (statusRef.current === 'connected') saveSessionVibe();
    const rid = roomIdRef.current;
    clearRoom();
    findPartnerEmittedRef.current = false;
    setConnectPhase(connected ? 'signaling' : 'webrtc');
    setStatus('searching');
    setGoodVibesSent(false); setGoodVibesMatch(false); setFaceBlur(false);
    setStrangerFilter('none'); setStrangerBlur(false);
    if (socket) {
      if (rid) socket.emit('leave-room', { roomId: rid });
      else socket.emit('cancel-find-partner');
    }
  }, [socket, clearRoom, saveSessionVibe, connected]);

  const requestSkip = useCallback(() => {
    if (statusRef.current === 'connected') {
      setShowSkipSheet(true);
      return;
    }
    executeSkip({});
  }, [executeSkip]);

  const handleSkip = executeSkip;

  const buildFindPartnerPayload = useCallback((extra = {}) => {
    const prefs = loadProMatchPrefs();
    const proOpts = { ...(proMatchOptsRef.current || {}), ...extra };
    let creatorToken = '';
    try {
      creatorToken = window.localStorage.getItem('mm_creator_session') || window.localStorage.getItem('mm_creatorId') || '';
    } catch { /* ignore */ }
    return {
      mode: 'video',
      interest: interest || 'general',
      nickname: 'Anonymous',
      conversationMode,
      topicContract,
      creatorToken: isCreator || creatorToken ? creatorToken : undefined,
      interests: matchMode === 'anyone' ? [] : [...new Set([...(selectedInterests || []), ...(interest && interest !== 'general' ? [interest] : [])])],
      matchCountryOnly: proOpts.matchCountryOnly ?? prefs.matchCountryOnly,
      matchRegionOnly: proOpts.matchRegionOnly ?? prefs.matchRegionOnly,
      matchGender: proOpts.matchGender ?? prefs.matchGender,
      gender: prefs.gender || '',
      reconnectToUserId: proOpts.reconnectToUserId || undefined,
    };
  }, [interest, conversationMode, topicContract, isCreator, selectedInterests, matchMode]);

  const handleStop = useCallback(() => {
    if (statusRef.current === 'connected') saveSessionVibe();
    const rid = roomIdRef.current;
    releaseAllMedia();
    clearRoom();
    disposeWarmPc();
    setConnectPhase('boot');
    setStatus('idle');
    setGoodVibesSent(false); setGoodVibesMatch(false); setFaceBlur(false);
    setStrangerFilter('none'); setStrangerBlur(false);
    if (rid && socket) socket.emit('leave-room', { roomId: rid });
    socket?.emit('cancel-find-partner');
  }, [socket, clearRoom, saveSessionVibe, releaseAllMedia, disposeWarmPc]);

  const handleBack = () => { handleStop(); onBack?.(); };

  const submitSafetyReport = ({ reason, block }) => {
    const targetId = peer?.socketId;
    if (socket && roomIdRef.current) {
      socket.emit('report-user', {
        roomId: roomIdRef.current,
        reason: String(reason || 'unspecified'),
        ...(targetId ? { targetSocketId: targetId } : {}),
        ...(block ? { block: true } : {}),
      });
      if (block && targetId) {
        setToast('User blocked — skipping to next match');
        setTimeout(() => handleSkip(), 400);
      }
    }
    mmDebug('report', reason, block);
  };

  const toggleMute = () => {
    if (!localStreamRef.current) return;
    const next = !muted;
    localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };

  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    const next = !cameraOff;
    localStreamRef.current.getVideoTracks().forEach((v) => (v.enabled = !next));
    setCameraOff(next);
    if (socket && roomIdRef.current) {
      socket.emit('video-style', { roomId: roomIdRef.current, cameraOff: next });
    }
  };

  const toggleFacingMode = async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(t => t.stop());
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: nextMode }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: true
      });
      localStreamRef.current = stream;
      setLocalStream(stream);

      peerConnectionsRef.current.forEach(pc => {
        const vs = pc.getSenders().find(s => s.track?.kind === 'video');
        if (vs) vs.replaceTrack(stream.getVideoTracks()[0]).catch(e => mmDebug('switchCam', e));
      });
      setToast(`📷 Switched to ${nextMode === 'user' ? 'Front' : 'Back'} Camera`);
    } catch (e) {
      // Fallback for devices with only one camera
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      setLocalStream(stream);
    }
  };

  const toggleFlip = () => {
    if (isMobile) toggleFacingMode();
    else setLocalMirrored((v) => !v);
  };

  const mirrorLocalVideo = isMobile ? facingMode === 'user' : localMirrored;

  const retryIce = useCallback(async () => {
    const remoteId = peer?.socketId;
    const rid = roomIdRef.current;
    if (!remoteId || !rid || !socket) return;
    const pc = peerConnectionsRef.current.get(remoteId);
    if (!pc || pc.signalingState === 'closed') return;
    const attempt = (iceRetryCountRef.current += 1);
    try {
      // Attempt 1 retries host/srflx candidates. Attempt 2+ forces TURN relay:
      // on symmetric NAT / restrictive mobile networks direct candidates can
      // never pair, and only a relay path produces video.
      const hasRelay = (iceServers || []).some((srv) => {
        const u = Array.isArray(srv.urls) ? srv.urls.join(' ') : String(srv.urls || '');
        return u.includes('turn:') || u.includes('turns:');
      });
      if (attempt >= 2 && hasRelay) {
        try {
          pc.setConfiguration({
            iceServers,
            iceCandidatePoolSize: 10,
            bundlePolicy: 'max-bundle',
            rtcpMuxPolicy: 'require',
            iceTransportPolicy: 'relay',
          });
          mmDebug('iceRestart.relayOnly', remoteId);
        } catch { /* older browsers ignore mid-call setConfiguration */ }
      }
      if (typeof pc.restartIce === 'function') pc.restartIce();
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      socket.emit('webrtc-signal', { roomId: rid, targetSocketId: remoteId, type: 'offer', signal: pc.localDescription });
      setToast(attempt >= 2 ? 'Switching to relay for a stable link…' : 'Reconnecting…');
      mmDebug('iceRestart', remoteId, 'attempt', attempt);
    } catch (e) {
      mmDebug('iceRestart.err', e);
      setToast('Could not retry link — try Next or Refresh camera');
    }
  }, [peer?.socketId, socket, iceServers]);

  /* Wifi -> cellular kills every candidate pair instantly, but WebRTC waits
     for `failed` before reacting, which is 10-15s of frozen video. Restart on
     the handover itself instead. */
  useNetworkRecovery(retryIce, status === 'connected' && !!peer?.socketId);

  const continueAudioOnly = useCallback(async () => {
    // Camera denied — fall back to mic-only so matching can proceed
    setMicBlocked(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      setLocalStream(stream);
      setAudioOnly(true);
      setCameraError(null);
      setCameraOff(true);
      setToast('🎙️ Camera unavailable — continuing in audio-only mode');
    } catch (e) {
      mmDebug('audioOnly.err', e);
      setMicBlocked(true);
      setCameraError('Camera and microphone are both unavailable. Grant permissions and retry.');
    }
  }, []);

  const retryMediaLocal = useCallback(async (opts) => {
    const quiet = opts?.quiet === true;
    try {
      const baseConstraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
        },
        audio: selectedAudioDeviceId
          ? { deviceId: { ideal: selectedAudioDeviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true },
      };
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(baseConstraints);
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode } }, audio: true });
      }
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      setLocalStream(stream);
      findPartnerEmittedRef.current = false;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      peerConnectionsRef.current.forEach((pc) => {
        if (pc.signalingState === 'closed') return;
        const vt = stream.getVideoTracks()[0];
        const at = stream.getAudioTracks()[0];
        pc.getSenders().forEach((s) => {
          if (s.track?.kind === 'video' && vt) s.replaceTrack(vt).catch(() => { });
          if (s.track?.kind === 'audio' && at) s.replaceTrack(at).catch(() => { });
        });
      });
      setCameraError(null);
      setMicBlocked(false);
      setAudioOnly(!stream.getVideoTracks().length);
      if (!quiet) setToast('Camera & mic refreshed');
      setP2pHealth('good');
    } catch (e) {
      mmDebug('retryMedia', e);
      setCameraError('Could not access camera/mic again.');
    }
  }, [facingMode, selectedAudioDeviceId]);

  const handleEsc = useCallback(() => {
    if (status === 'connected' || status === 'searching' || status === 'disconnected') {
      handleStop();
      setToast('Chat ended — press Esc to start again');
    } else if (status === 'idle') {
      // Welcome screen: Esc is the "start" key, matching the on-screen hint.
      handleStart();
    } else {
      handleBack();
    }
  }, [status, handleStop, handleBack, handleStart]);

  const escTimerRef = useRef(null);
  const escArmedRef = useRef(false);

  const handleEscapeKey = useCallback(() => {
    if (escArmedRef.current) {
      clearTimeout(escTimerRef.current);
      escArmedRef.current = false;
      if (status === 'connected') {
        requestSkip();
        setToast('Choose your next match…');
      } else if (status === 'idle' || status === 'disconnected') {
        handleStart();
        setToast('Searching for someone new…');
      } else if (status === 'searching') {
        handleSkip();
        setToast('Finding a new match…');
      }
      return;
    }

    escArmedRef.current = true;
    escTimerRef.current = setTimeout(() => {
      escArmedRef.current = false;
      handleEsc();
    }, 320);
  }, [status, handleEsc, handleSkip, handleStart, handleStop]);

  useEffect(() => () => clearTimeout(escTimerRef.current), []);

  useEffect(() => {
    const handleDown = (e) => {
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
      // A focused button already handles Enter/Space itself.
      if ((e.key === 'Enter' || e.key === ' ') && document.activeElement?.tagName === 'BUTTON') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (status === 'connected') {
          requestSkip();
        } else if (status === 'searching') {
          executeSkip({});
          setToast('Finding a new match…');
        }
        return;
      }
      if (e.key === 'Enter' && status === 'idle') {
        e.preventDefault();
        handleStart();
        setToast('Searching for someone new…');
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        handleEscapeKey();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (status === 'idle') handleBack();
        else handleEsc();
        return;
      }
      if (e.code === 'KeyM') { e.preventDefault(); toggleMute(); }
      if (e.code === 'KeyV') { e.preventDefault(); toggleCamera(); }
      if (e.code === 'KeyB') {
        e.preventDefault();
        setFaceBlur((prev) => {
          const next = !prev;
          try { localStorage.setItem('mm_face_blur', next ? '1' : '0'); } catch { /* ignore */ }
          return next;
        });
      }
      if (e.code === 'KeyC') { e.preventDefault(); setShowChat(prev => !prev); }
      if (e.key.toLowerCase() === 's' && status === 'idle') { e.preventDefault(); handleStart(); }
    };

    window.addEventListener('keydown', handleDown);
    return () => window.removeEventListener('keydown', handleDown);
  }, [handleSkip, handleStop, toggleMute, toggleCamera, handleStart, handleEsc, handleEscapeKey, status]);

  const toggleInterestTag = (tag) => {
    setSelectedInterests(prev =>
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  useEffect(() => {
    const handleVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      if (!peer?.stream) return;
      peer.stream.getVideoTracks().forEach((t) => { t.enabled = !hidden; });
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [peer]);

  useEffect(() => {
    if (socket && roomIdRef.current && status === 'connected') {
      socket.emit('video-style', { roomId: roomIdRef.current, filter: activeFilter, blur: false });
    }
  }, [activeFilter, socket, status]);

  const balanceRef = useRef(balance);
  useEffect(() => {
    balanceRef.current = balance;
  }, [balance]);

  useEffect(() => {
    if (!isCreator && activeFilter !== 'none') setActiveFilter('none');
  }, [isCreator, activeFilter]);

  useEffect(() => {
    if (!isCreator) {
      setFilterTimer(0);
      return;
    }
    if (activeFilter === 'none') {
      setFilterTimer(0);
      return;
    }

    // Set 60s timer for the premium filter
    setFilterTimer(60);

    const tickInterval = setInterval(() => {
      setFilterTimer(prev => {
        if (prev <= 1) {
          setActiveFilter('none');
          setToast('📺 Premium filter duration expired. Reverted to Normal.');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(tickInterval);
  }, [activeFilter, isCreator]);

  const handleFilterSelect = (filterId) => {
    if (!isCreator) return;
    if (filterId === 'none') {
      setActiveFilter('none');
      setShowFilterMenu(false);
      return;
    }

    const COST = 15;
    if (coins < COST) {
      setToast(`⚠️ You need ${COST} Nuts for Premium Filters.`);
      return;
    }

    setShowFilterMenu(false);
    // Turn the filter on only once the server has really charged for it.
    spendCoins(socket, 'Premium Video Filter (60s)').then((paid) => {
      if (!paid.ok) {
        setToast(`⚠️ ${paid.error || `You need ${COST} Nuts for Premium Filters.`}`);
        return;
      }
      setDeductionValue(COST);
      setShowDeductionAnim(true);
      setTimeout(() => setShowDeductionAnim(false), 2000);
      setActiveFilter(filterId);
      setToast(`✨ Premium Filter Active: 60s duration started.`);
    });
  };

  useEffect(() => {
    if (status === 'connected') {
      setTimeout(() => inputRef.current?.focus(), 500);
      // Replace the "finding" line rather than stacking under it — the chat
      // should read as one status that changed, not a log of two events.
      setMessages((prev) => [
        ...prev.filter((x) => x.kind !== 'match-searching'),
        connectedMessage(peerCountryRef.current),
      ]);
      playConnectSound();
      setIsModerating(true);
      const timer = setTimeout(() => setIsModerating(false), 3000);
      return () => clearTimeout(timer);
    } else if (status === 'searching') {
      peerCountryRef.current = '';
      // One searching line at a time — a skip should replace it, not queue
      // another one behind the last.
      setMessages((prev) => [
        ...prev.filter((x) => x.kind !== 'match-searching' && x.kind !== 'match-connected'),
        searchingMessage(),
      ]);
      setIsModerating(false);
    } else if (status === 'disconnected') {
      playDisconnectSound();
      setIsModerating(false);
    } else {
      setIsModerating(false);
    }
  }, [status]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const createPeerConnection = useCallback((remoteId) => {
    if (peerConnectionsRef.current.has(remoteId)) return peerConnectionsRef.current.get(remoteId);
    disposeWarmPc();
    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 10,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
      iceTransportPolicy: 'all',
    });

    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    }
    // Ensure both m-lines exist so negotiation works in audio-only / no-stream cases
    if (!stream || stream.getVideoTracks().length === 0) {
      pc.addTransceiver('video', { direction: 'recvonly' });
    }
    if (!stream || stream.getAudioTracks().length === 0) {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (e) => {
      // Trickle ICE — emit each candidate immediately (buffer if room not ready yet)
      emitIceCandidate(remoteId, e.candidate || null);
    };

    pc.ontrack = (e) => {
      const info = peerInfoRef.current.get(remoteId) || {};
      const track = e.track;
      if (!track) return;

      setPeer((prev) => {
        const base = prev?.socketId === remoteId ? prev.stream : null;
        const stream = mergeTrackIntoStream(base, track);
        return {
          socketId: remoteId,
          stream,
          nickname: info.nickname || prev?.nickname,
          country: info.country || prev?.country,
          isCreator: typeof info.isCreator === 'boolean' ? info.isCreator : prev?.isCreator,
        };
      });
      if (track.kind === 'video') {
        setConnectPhase('video');
      }
    };

    pc.onconnectionstatechange = () => {
      mmDebug('pc', remoteId, pc.connectionState);
      const cs = pc.connectionState;
      if (cs === 'failed' || cs === 'closed') setP2pHealth('failed');
      else if (cs === 'connected') setP2pHealth('good');
    };

    pc.oniceconnectionstatechange = () => {
      const ice = pc.iceConnectionState;
      mmDebug('ice', remoteId, ice);
      if (ice === 'connected' || ice === 'completed') {
        setP2pHealth('good');
        iceRetryCountRef.current = 0;
        if (healthTimerRef.current) clearTimeout(healthTimerRef.current);
        // Start low → ramp to 720p once path is viable
        if (qualityRampCleanupRef.current) qualityRampCleanupRef.current();
        const forceLow = lowBandwidth || getPrefs().videoQuality === 'low';
        qualityRampCleanupRef.current = scheduleQualityRamp({
          stream: localStreamRef.current,
          getPeerConnection: () => peerConnectionsRef.current.get(remoteId),
          forceLow,
        });
        applySenderBitrate(pc, forceLow ? QUALITY_LADDER.low.maxBitrate : QUALITY_LADDER.boot.maxBitrate);
      } else if (ice === 'failed') {
        setP2pHealth('failed');
      } else if (ice === 'disconnected' || ice === 'checking') {
        if (healthTimerRef.current) clearTimeout(healthTimerRef.current);
        healthTimerRef.current = setTimeout(() => {
          const cur = peerConnectionsRef.current.get(remoteId);
          if (cur === pc && pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed') {
            setP2pHealth((h) => (h === 'failed' ? 'failed' : 'unstable'));
          }
        }, 2500);
      }

      if (ice === 'failed' || ice === 'disconnected') {
        setP2pHealth('unstable');
      }
    };

    // Cap bitrate immediately so first frames stay light
    applySenderBitrate(pc, QUALITY_LADDER.boot.maxBitrate);
    flushPendingOutIce(remoteId);

    peerConnectionsRef.current.set(remoteId, pc);
    pcRef.current = pc;
    return pc;
  }, [socket, iceServers, disposeWarmPc, emitIceCandidate, flushPendingOutIce, lowBandwidth]);

  // Hot-swap TURN credentials onto live peer connections once they load.
  // setConfiguration() replaces the WHOLE config, and bundlePolicy /
  // rtcpMuxPolicy may not change after construction — passing a partial object
  // makes the browser throw and the new TURN credentials silently never apply.
  // So we always re-send the full config, preserving any relay escalation.
  useEffect(() => {
    if (!iceServers?.length) return;
    peerConnectionsRef.current.forEach((pc) => {
      try {
        if (pc.signalingState === 'closed') return;
        const current = pc.getConfiguration?.() || {};
        pc.setConfiguration({
          iceServers,
          iceCandidatePoolSize: 10,
          bundlePolicy: current.bundlePolicy || 'max-bundle',
          rtcpMuxPolicy: current.rtcpMuxPolicy || 'require',
          iceTransportPolicy: current.iceTransportPolicy || 'all',
        });
      } catch { /* older browsers reject mid-call reconfiguration */ }
    });
  }, [iceServers]);

  const makingOffer = useRef(false);
  const ignoreOffer = useRef(false);

  const doOffer = useCallback(async (remoteId) => {
    const rid = roomIdRef.current;
    if (!rid || !socket) return;
    const pc = createPeerConnection(remoteId);
    try {
      makingOffer.current = true;
      setConnectPhase('negotiating');
      const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
      await pc.setLocalDescription(offer);
      emitWebRtcSignal(remoteId, 'offer', pc.localDescription);
      emitIceCandidate(remoteId, null);
      mmDebug('offer', remoteId, pc.signalingState);
    } catch (err) {
      mmDebug('offer.err', err);
      pendingOfferRef.current = remoteId;
    } finally {
      makingOffer.current = false;
    }
  }, [socket, createPeerConnection, emitWebRtcSignal, emitIceCandidate]);

  const doAnswer = useCallback(async (remoteId, offer) => {
    if (!socket) return;
    const rid = roomIdRef.current;
    if (!rid) {
      pendingAnswerRef.current = { from: remoteId, signal: offer };
      return;
    }
    const pc = createPeerConnection(remoteId);
    try {
      setConnectPhase('negotiating');
      const isOffer = offer.type === 'offer';
      const collision = isOffer && (makingOffer.current || pc.signalingState !== 'stable');
      const polite = socket.id < remoteId;
      ignoreOffer.current = !polite && collision;

      if (ignoreOffer.current) return;

      if (collision && polite) {
        await pc.setLocalDescription({ type: 'rollback' });
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
      } else {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
      }

      if (isOffer) {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        emitWebRtcSignal(remoteId, 'answer', pc.localDescription);
        emitIceCandidate(remoteId, null);

        const pend = pendingCandidatesRef.current.get(remoteId) || [];
        for (const c of pend) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => { });
        pendingCandidatesRef.current.set(remoteId, []);
      }
    } catch (err) {
      mmDebug('negotiation.err', err);
      pendingAnswerRef.current = { from: remoteId, signal: offer };
    }
  }, [socket, createPeerConnection, emitWebRtcSignal, emitIceCandidate]);

  useEffect(() => {
    if (!localStream || !roomIdRef.current) return;
    const po = pendingOfferRef.current;
    if (po && peer?.socketId === po) {
      pendingOfferRef.current = null;
      doOffer(po);
    }
    const pa = pendingAnswerRef.current;
    if (pa) {
      pendingAnswerRef.current = null;
      doAnswer(pa.from, pa.signal);
    }
  }, [localStream, peer?.socketId, doOffer, doAnswer]);

  // Match as soon as camera is ready — STUN fallback is already in iceServers;
  // waiting on TURN fetch only delays first connect.
  useEffect(() => {
    if (!socket || !connected || status !== 'searching' || roomIdRef.current) return;
    if (!streamHasLiveTracks(localStreamRef.current)) return;
    if (findPartnerEmittedRef.current) return;
    findPartnerEmittedRef.current = true;
    setConnectPhase('matching');
    socket.emit('find-partner', buildFindPartnerPayload());
    proMatchOptsRef.current = {};
  }, [socket, connected, status, localStream, interest, nickname, conversationMode, topicContract, isCreator]);

  // If we stall on Signaling with a live camera, re-queue (covers dropped emit / reconnect races).
  useEffect(() => {
    if (!socket || !connected || status !== 'searching' || roomIdRef.current) return undefined;
    if (connectPhase !== 'signaling' && connectPhase !== 'webrtc') return undefined;
    const t = setTimeout(() => {
      if (roomIdRef.current || statusRef.current !== 'searching') return;
      if (!streamHasLiveTracks(localStreamRef.current)) return;
      findPartnerEmittedRef.current = false;
      setConnectPhase('matching');
      findPartnerEmittedRef.current = true;
      socket.emit('find-partner', buildFindPartnerPayload());
      proMatchOptsRef.current = {};
    }, 2500);
    return () => clearTimeout(t);
  }, [socket, connected, status, connectPhase, localStream, interest, nickname, conversationMode, topicContract, isCreator, selectedInterests]);

  useEffect(() => {
    if (!socket) return undefined;
    const onNeedCoins = (data) => {
      setNeedCoins(data || { message: 'Not enough Nuts' });
      setToast(data?.message || 'Not enough Nuts for that option');
    };
    const onPaused = (data) => {
      setSessionPaused(true);
      setVideoSession(data?.session || { paused: true, unlimited: false, remainingSeconds: 0 });
      const stream = localStreamRef.current;
      stream?.getVideoTracks?.().forEach((t) => { t.enabled = false; });
    };
    const onExtended = (data) => {
      setSessionPaused(false);
      setVideoSession(data?.session || { unlimited: !!data?.unlimited });
      const stream = localStreamRef.current;
      stream?.getVideoTracks?.().forEach((t) => { t.enabled = true; });
      setToast(data?.unlimited ? 'Unlimited video for this match' : 'Video time extended');
    };
    const onWarn = (data) => {
      setVideoSession(data?.session || { remainingSeconds: data?.remainingSeconds });
      setToast('About one minute of free video left');
    };
    const onConnectReq = (data) => setConnectInvite(data);
    const onConnectSent = () => setConnectStatus('sent');
    const onConnectAcc = (data) => {
      setConnectInvite(null);
      setConnectStatus('accepted');
      if (data?.needsIdentity) setToast('Sign in with a voice name later to save this connection');
      else setToast('You stayed connected');
    };
    const onConnectDec = () => {
      setConnectStatus('');
      setToast('They passed on staying connected');
    };
    const onCreatorProfile = (data) => {
      setPeer((prev) => prev && prev.socketId === data?.socketId
        ? { ...prev, isCreator: true, creatorBadge: true, creatorHandle: data.creatorHandle, nickname: data.creatorHandle || prev.nickname }
        : prev);
    };
    const onStats = (data) => setCreatorStats(data);
    socket.on('video:need-coins', onNeedCoins);
    socket.on('video:session-paused', onPaused);
    socket.on('video:session-extended', onExtended);
    socket.on('video:time-warning', onWarn);
    socket.on('match-connect-request', onConnectReq);
    socket.on('match-connect-sent', onConnectSent);
    socket.on('match-connect-accepted', onConnectAcc);
    socket.on('match-connect-declined', onConnectDec);
    socket.on('creator:profile', onCreatorProfile);
    socket.on('creator:video-stats', onStats);
    return () => {
      socket.off('video:need-coins', onNeedCoins);
      socket.off('video:session-paused', onPaused);
      socket.off('video:session-extended', onExtended);
      socket.off('video:time-warning', onWarn);
      socket.off('match-connect-request', onConnectReq);
      socket.off('match-connect-sent', onConnectSent);
      socket.off('match-connect-accepted', onConnectAcc);
      socket.off('match-connect-declined', onConnectDec);
      socket.off('creator:profile', onCreatorProfile);
      socket.off('creator:video-stats', onStats);
    };
  }, [socket]);

  useEffect(() => {
    if (!videoSession?.endsAt || videoSession.unlimited || sessionPaused) return undefined;
    const t = setInterval(() => {
      setVideoSession((prev) => {
        if (!prev?.endsAt || prev.unlimited) return prev;
        return { ...prev, remainingSeconds: Math.max(0, Math.ceil((prev.endsAt - Date.now()) / 1000)) };
      });
    }, 1000);
    return () => clearInterval(t);
  }, [videoSession?.endsAt, videoSession?.unlimited, sessionPaused]);

  // Auto-recover if connected but remote video never arrives.
  useEffect(() => {
    if (status !== 'connected' || !peer?.socketId) {
      if (negotiationRetryRef.current) {
        clearTimeout(negotiationRetryRef.current);
        negotiationRetryRef.current = null;
      }
      return;
    }
    negotiationRetryRef.current = setTimeout(() => {
      if (hasLiveRemoteVideo(peer?.stream)) return;
      mmDebug('negotiationRetry', peer.socketId);
      retryIce();
    }, 7000);
    return () => {
      if (negotiationRetryRef.current) {
        clearTimeout(negotiationRetryRef.current);
        negotiationRetryRef.current = null;
      }
    };
  }, [status, peer?.socketId, peer?.stream, retryIce]);

  const addIce = useCallback(async (remoteId, candidate) => {
    const pc = peerConnectionsRef.current.get(remoteId);
    const pend = pendingCandidatesRef.current.get(remoteId) || [];
    // End-of-candidates
    if (candidate == null) {
      if (pc) {
        try { await pc.addIceCandidate(null); } catch { /* ignore */ }
      }
      return;
    }
    if (!pc) {
      pend.push(candidate);
      pendingCandidatesRef.current.set(remoteId, pend);
      return;
    }
    const add = async (c) => {
      try {
        await pc.addIceCandidate(c == null ? null : new RTCIceCandidate(c));
        return true;
      } catch {
        return false;
      }
    };
    const ok = await add(candidate);
    if (!ok) {
      pend.push(candidate);
      pendingCandidatesRef.current.set(remoteId, pend);
      return;
    }
    for (const c of pend) await add(c);
    pendingCandidatesRef.current.set(remoteId, []);
  }, []);

  useEffect(() => {
    if (!socket) return;

    const onPartnerFound = (data) => {
      disposeWarmPc();
      roomIdRef.current = data.roomId;
      setRoomId(data.roomId);
      const p = data.peer;
      setConnectPhase('matched');
      playMatch();
      if (p?.socketId) {
        peerInfoRef.current.set(p.socketId, { nickname: p.nickname, country: p.country, isCreator: p.isCreator });
      setPeer({ socketId: p.socketId, userId: p.userId, nickname: p.nickname, country: p.country, isCreator: p.isCreator, stream: null });
      setSharedInterests(Array.isArray(data.sharedInterests) ? data.sharedInterests : []);
      setVideoSession(data.videoSession || { unlimited: true });
      setSessionPaused(!!data.videoSession?.paused);
      setConnectInvite(null);
      setConnectStatus('');
      setNeedCoins(null);
      if (data.mutualSkipReconnect) setToast('↩️ Reconnected — you both skipped at the same time');
      createPeerConnection(p.socketId);
        flushPendingOutIce(p.socketId);
        if (socket.id < p.socketId) {
          if (localStreamRef.current) doOffer(p.socketId);
          else pendingOfferRef.current = p.socketId;
        } else {
          const pa = pendingAnswerRef.current;
          if (pa?.from === p.socketId && localStreamRef.current) {
            pendingAnswerRef.current = null;
            doAnswer(pa.from, pa.signal);
          }
        }
      }
      setStatus('connected');
      setP2pHealth('good');
      setGoodVibesSent(false);
      setGoodVibesMatch(false);
      if (autoStrangerBlur && !unique.consentComplete) {
        setStrangerBlur(true);
        setShowStrangerReveal(true);
      }
      onJoined?.(data.roomId);
      if (getPrefs().notifyBrowser) notifyIfBackground('Match found', 'Someone joined your Helloooo video chat 👋.');
    };

    const onHistory = (data) => {
      if (data.roomId === roomIdRef.current) setMessages(data.messages || []);
    };

    const onMsg = (data) => {
      if (data.roomId === roomIdRef.current) {
        setMessages((m) => [...m.slice(-100), data]);
        if (data.socketId !== socket.id) {
          playMessageSound();
          if (isMobile && (!showChat || chatCollapsed)) setChatUnread((n) => n + 1);
        }
      }
    };

    const onUserLeft = (data) => {
      const leftId = data?.socketId || [...peerConnectionsRef.current.keys()][0];
      hardClosePeer(leftId);
      setPeer((prev) => {
        if (prev?.stream) {
          prev.stream.getTracks().forEach((t) => {
            try { t.stop(); t.enabled = false; } catch { /* ignore */ }
          });
        }
        return null;
      });
      playDisconnectSound();
      clearTimeout(userLeftTimerRef.current);
      clearTimeout(partnerLeftTimerRef.current);
      setPartnerLeft(false);
      handleSkip();
    };

    const onRoomEndedByAdmin = (data) => {
      setToast(data?.message || '⚠️ This session was terminated by administrative protocol.');
      setTimeout(() => handleBack(), 2000);
    };

    const onSessionTerminatedByAdmin = (data) => {
      setToast(data?.message || '⚠️ Your session was terminated by a moderator.');
      setTimeout(() => handleBack(), 2500);
    };

    const onWaiting = () => setStatus('searching');
    const onSystemMsg = (data) => setMessages((m) => [...m, { id: nextMsgId('sys'), system: true, text: `📢 ADMIN: ${data.message}`, ts: Date.now() }]);
    const onMaintenance = (data) => {
      setToast(data.message || 'System is going into maintenance mode.');
      setTimeout(() => { window.location.href = '/'; }, 1500);
    };

    const onStrangerVideoStyle = (data) => {
      setStrangerFilter(data.filter || 'none');
      setStrangerBlur(!!data.blur);
      setStrangerCameraOff(!!data.cameraOff);
    };

    const onSignal = async (data) => {
      const from = data.fromSocketId;
      if (!from || from === socket.id) return;
      peerInfoRef.current.set(from, {
        nickname: data.fromNickname,
        country: data.fromCountry,
        isCreator: !!data.fromIsCreator
      });
      setPeer(prev => {
        if (prev?.socketId === from) return { ...prev, isCreator: !!data.fromIsCreator, nickname: data.fromNickname || prev.nickname };
        return { socketId: from, isCreator: !!data.fromIsCreator, nickname: data.fromNickname, country: data.fromCountry, stream: prev?.stream };
      });
      if (data.type === 'offer') {
        if (data.roomId && !roomIdRef.current) {
          roomIdRef.current = data.roomId;
          setRoomId(data.roomId);
        }
        if (localStreamRef.current && roomIdRef.current) doAnswer(from, data.signal);
        else pendingAnswerRef.current = { from, signal: data.signal };
      }
      else if (data.type === 'answer') {
        const pc = peerConnectionsRef.current.get(from);
        if (pc) {
          try {
            if (pc.signalingState !== 'have-local-offer') return;
            await pc.setRemoteDescription(new RTCSessionDescription(data.signal));
            const pend = pendingCandidatesRef.current.get(from) || [];
            for (const c of pend) {
              try { if (c) await pc.addIceCandidate(new RTCIceCandidate(c)); } catch { /* ignore */ }
            }
            pendingCandidatesRef.current.set(from, []);
          } catch (err) { mmDebug('setRemoteDesc', err); }
        }
      } else if (data.type === 'ice-candidate') {
        addIce(from, data.signal ?? null);
      }
    };

    socket.on('partner-found', onPartnerFound);
    socket.on('chat-history', onHistory);
    socket.on('chat-message', onMsg);
    socket.on('user-left', onUserLeft);
    socket.on('waiting-for-partner', onWaiting);
    socket.on('webrtc-signal', onSignal);
    socket.on('system-announcement', onSystemMsg);
    socket.on('stranger-video-style', onStrangerVideoStyle);
    socket.on('system-maintenance', onMaintenance);
    socket.on('room-ended-by-admin', onRoomEndedByAdmin);
    socket.on('session-terminated-by-admin', onSessionTerminatedByAdmin);
    const onContentFlaggedMsg = (data) => {
      setMessages(m => [...m, { id: nextMsgId('sys'), system: true, text: `🛡️ ${data.message}`, ts: Date.now() }]);
      playDisconnectSound();
    };
    const onServerError = (data) => {
      const msg = data?.message || 'Something went wrong.';
      setMessages(m => [...m, { id: nextMsgId('sys'), system: true, text: `❌ ERROR: ${msg}`, ts: Date.now() }]);
      setToast(`⚠️ ${msg}`);
    };
    socket.on('content-flagged', onContentFlaggedMsg);
    socket.on('error', onServerError);
    const onSignalRateLimited = (data) => {
      const msg = data?.message || 'Too many connection signals. Please wait a moment.';
      setToast(typeof msg === 'string' ? `⏱️ ${msg}` : '⏱️ Rate limited — slow down for a few seconds.');
    };
    socket.on('signal-rate-limited', onSignalRateLimited);

    const onRoomReaction = ({ emoji }) => {
      const id = Math.random().toString(36).slice(2, 9);
      setLocalReactions((prev) => [...prev.slice(-12), { id, emoji, x: 20 + Math.random() * 60, y: 45 + Math.random() * 35 }]);
      setTimeout(() => setLocalReactions((prev) => prev.filter((r) => r.id !== id)), 3500);
    };
    const onPeerRecording = ({ recording }) => setPeerRecording(!!recording);
    const onTipReceived = ({ fromNickname, amount }) => setToast(`💰 ${fromNickname} tipped you ${amount} Nuts!`);

    socket.on('room-reaction', onRoomReaction);
    socket.on('peer-recording-status', onPeerRecording);
    socket.on('creator-tip-received', onTipReceived);
    const onSocketConnect = () => {
      mmDebug('socket.connected', socket.id);
      if (firstSocketConnectRef.current) {
        firstSocketConnectRef.current = false;
        return;
      }
      setMessages((m) => [...m, { id: nextMsgId('sys'), system: true, text: '✅ Reconnected to chat server.', ts: Date.now() }]);
      // Re-enter matchmaking after reconnect (socket.id changed; old queue entry is gone)
      if (!roomIdRef.current && statusRef.current === 'searching' && localStreamRef.current) {
        findPartnerEmittedRef.current = true;
        setConnectPhase('matching');
        socket.emit('find-partner', buildFindPartnerPayload());
      }
    };
    const onSocketDisconnect = (reason) => {
      mmDebug('socket.disconnected', reason);
      if (reason === 'io server disconnect' || reason === 'transport close' || reason === 'ping timeout') {
        setMessages(m => [...m, { id: nextMsgId('sys'), system: true, text: '⚠️ Connection lost. Reconnecting… stay on this screen.', ts: Date.now() }]);
      }
    };
    socket.on('connect', onSocketConnect);
    socket.on('disconnect', onSocketDisconnect);

    return () => {
      clearTimeout(userLeftTimerRef.current);
      clearTimeout(partnerLeftTimerRef.current);
      socket.off('partner-found', onPartnerFound);
      socket.off('chat-history', onHistory);
      socket.off('chat-message', onMsg);
      socket.off('user-left', onUserLeft);
      socket.off('waiting-for-partner', onWaiting);
      socket.off('webrtc-signal', onSignal);
      socket.off('system-announcement', onSystemMsg);
      socket.off('stranger-video-style', onStrangerVideoStyle);
      socket.off('system-maintenance', onMaintenance);
      socket.off('room-ended-by-admin', onRoomEndedByAdmin);
      socket.off('session-terminated-by-admin', onSessionTerminatedByAdmin);
      socket.off('content-flagged', onContentFlaggedMsg);
      socket.off('error', onServerError);
      socket.off('signal-rate-limited', onSignalRateLimited);
      socket.off('room-reaction', onRoomReaction);
      socket.off('peer-recording-status', onPeerRecording);
      socket.off('creator-tip-received', onTipReceived);
      socket.off('connect', onSocketConnect);
      socket.off('disconnect', onSocketDisconnect);
    };
  }, [socket, interest, nickname, conversationMode, topicContract, isCreator, onJoined, doOffer, doAnswer, addIce, handleBack, handleSkip, createPeerConnection, hardClosePeer, autoStrangerBlur, isMobile, showChat, chatCollapsed, disposeWarmPc, emitWebRtcSignal, flushPendingOutIce]);

  useEffect(() => {
    if (!isTranslatorActive) return;

    const untranslated = messages.filter(m => !m.fromSelf && !m.translated && !m.system && m.text && m.text.length > 2);
    if (untranslated.length === 0) return;

    const target = untranslated[untranslated.length - 1];
    const translateMsg = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/ai/translate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: target.text, to: 'English' })
        });
        if (res.ok) {
          const data = await res.json();
          setMessages(prev => prev.map(m => (m.id === target.id || (m.text === target.text && m.ts === target.ts)) ? { ...m, translated: data.translated } : m));
        }
      } catch (e) { }
    };
    translateMsg();
  }, [messages, isTranslatorActive]);

  const startRecording = () => {
    if (!localStream || !peer?.stream) { setToast('⚠️ Ensure both local and stranger video are active to record.'); return; }

    // DVR Engine: Real-time Canvas Compositing
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');

    // Internal hidden video elements for capture
    const v1 = document.createElement('video');
    v1.srcObject = localStream;
    v1.play();
    const v2 = document.createElement('video');
    v2.srcObject = peer.stream;
    v2.play();

    const draw = () => {
      if (!isRecordingRef.current) return;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Main: Stranger (Scaled)
      ctx.drawImage(v2, 0, 0, 1280, 720);

      // PinP: Self (Bordered Glass Look)
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 4;
      ctx.strokeRect(958, 498, 304, 204);
      ctx.drawImage(v1, 960, 500, 300, 200);

      requestAnimationFrame(draw);
    };

    isRecordingRef.current = true;
    setIsRecording(true);
    emitRecordingStatus(true);
    draw();

    const captureStream = canvas.captureStream(30);
    const recorder = new MediaRecorder(captureStream, { mimeType: 'video/webm;codecs=vp9' });
    chunksRef.current = [];

    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Helloooo_CreatorCapture_${Date.now()}.webm`;
      a.click();
      isRecordingRef.current = false;
      setIsRecording(false);
      emitRecordingStatus(false);
    };

    recorder.start(1000);
    recorderRef.current = recorder;
    setToast('🎥 REC STARTED');
  };

  const stopRecording = () => {
    if (recorderRef.current) {
      isRecordingRef.current = false;
      recorderRef.current.stop();
      emitRecordingStatus(false);
      setToast('🎥 REC SAVED');
    }
  };

  const startYoutubeLive = async (streamKey) => {
    const local = localStreamRef.current;
    if (!local) {
      setToast('⚠️ Start your camera first.');
      throw new Error('Start your camera first.');
    }
    const composite = buildVideoChatLiveStream(local, peer?.stream || null);
    liveCompositeRef.current = composite;
    try {
      await youtubeLive.startLive(streamKey, composite);
      setShowLiveModal(false);
      setToast('🔴 Live on YouTube');
    } catch (err) {
      releaseLiveStream(composite);
      liveCompositeRef.current = null;
      setToast(`⚠️ ${err.message || 'Could not go live'}`);
      throw err;
    }
  };

  const stopYoutubeLive = () => {
    youtubeLive.stopLive();
    setToast('Live stream ended');
  };

  const send3dEmoji = (emojiObj) => {
    if (coins < 5) { setToast('⚠️ Need 5 Nuts for 3D Emoji!'); return; }
    const r = roomIdRef.current;
    if (socket && r) {
      socket.emit('send-3d-emoji', { roomId: r, emoji: emojiObj });
      setShowEmojiPicker(false);
    }
  };

  const processUpload = (file) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const r = roomIdRef.current;
      if (!socket || !r) return;
      const type = file.type.startsWith('video') ? 'video' : 'image';
      const content = ev.target.result;
      setMessages(prev => [
        ...prev.slice(-100),
        {
          id: `local-med-${nextMsgId()}`,
          type,
          content,
          nickname,
          ts: Date.now(),
          socketId: socket.id,
          media: true,
        },
      ]);
      socket.emit('send-media', { roomId: r, type, content });
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!socket) return;
    const on3dEmoji = (data) => {
      if (data.roomId && data.roomId !== roomIdRef.current) return;
      setActive3dEmoji(data);
      setMessages(prev => [...prev.slice(-100), {
        id: nextMsgId('emoji'),
        text: `Sent a 3D ${data.emoji?.char || data.emoji}`,
        socketId: data.socketId,
        nickname: data.nickname,
        ts: Date.now(),
        isEmoji: true,
        fromSelf: data.socketId === socket.id
      }]);
      setTimeout(() => setActive3dEmoji(null), 4000);
    };
    const onMediaMessage = (data) => {
      if (data.roomId && data.roomId !== roomIdRef.current) return;
      setMessages(prev => [...prev.slice(-100), { ...data, media: true }]);
    };
    socket.on('3d-emoji', on3dEmoji);
    socket.on('media-message', onMediaMessage);
    return () => {
      socket.off('3d-emoji', on3dEmoji);
      socket.off('media-message', onMediaMessage);
    };
  }, [socket]);

  const releaseAllMediaRef = useRef(releaseAllMedia);
  const clearRoomRef = useRef(clearRoom);
  useEffect(() => { releaseAllMediaRef.current = releaseAllMedia; }, [releaseAllMedia]);
  useEffect(() => { clearRoomRef.current = clearRoom; }, [clearRoom]);

  // True unmount only — empty deps so socket reconnect does not tear down media.
  useEffect(() => () => {
    try {
      const s = window.socket;
      s?.emit('cancel-find-partner');
      if (roomIdRef.current) s?.emit('leave-room', { roomId: roomIdRef.current });
    } catch { /* ignore */ }
    releaseAllMediaRef.current?.();
    clearRoomRef.current?.();
  }, []);

  const switchAudioDevice = useCallback(async (deviceId) => {
    if (!deviceId) return;
    setSelectedAudioDeviceId(deviceId);
    try { localStorage.setItem('mm_audioDeviceId', deviceId); } catch { /* ignore */ }
    const current = localStreamRef.current;
    if (!current) return;
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { ideal: deviceId }, echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      const newTrack = micStream.getAudioTracks()[0];
      if (!newTrack) return;
      const oldTrack = current.getAudioTracks()[0];
      if (oldTrack) {
        current.removeTrack(oldTrack);
        try { oldTrack.stop(); } catch { /* ignore */ }
      }
      current.addTrack(newTrack);
      peerConnectionsRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (sender) sender.replaceTrack(newTrack).catch(() => {});
      });
      setLocalStream(new MediaStream(current.getTracks()));
      localStreamRef.current = current;
    } catch (e) {
      mmDebug('switchAudio', e);
      setToast('Could not switch microphone');
    }
  }, []);

  const sendMsg = () => {
    const t = input.trim();
    const r = roomIdRef.current;
    if (!t || !socket || !r) return;
    const payload = { roomId: r, text: t };
    if (replyingTo) {
      payload.replyTo = { id: replyingTo.id, text: replyingTo.text, nickname: replyingTo.nickname || 'Stranger' };
    }
    socket.emit('send-message', payload);
    socket.emit('typing', { roomId: r, isTyping: false });
    setInput('');
    setReplyingTo(null);
  };

  const handleVoiceMessage = (audioDataUrl) => {
    if (!socket || !roomIdRef.current) return;
    socket.emit('send-message', { roomId: roomIdRef.current, text: audioDataUrl, type: 'voice' });
  };

  const handleInputChange = (value) => {
    setInput(value);
    const r = roomIdRef.current;
    if (!socket || !r) return;
    socket.emit('typing', { roomId: r, isTyping: value.length > 0 });
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      socket.emit('typing', { roomId: r, isTyping: false });
    }, 2000);
  };

  const scrollToChat = () => {
    if (status !== 'connected') return;
    if (!chatCollapsed) {
      setChatCollapsed(true);
      return;
    }
    setShowChat(true);
    setChatCollapsed(false);
    requestAnimationFrame(() => {
      chatPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      const el = document.getElementById('video-chat-messages');
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  const chatMyCountry = myCountry || country;
  const chatPeerCountry = peer?.country;

  const toggleRemoteFullscreen = () => {
    const el = remoteStageRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else el.requestFullscreen?.();
    } catch { /* unsupported (iOS Safari) */ }
  };

  const renderDeskToolbar = (extraClass = '') => {
    const Wrapper = extraClass.includes('inline') ? 'div' : 'footer';
    return (
    <Wrapper className={`mm-desk-toolbar${extraClass ? ` ${extraClass}` : ''}`}>
      <button type="button" onClick={toggleMute} className={`mm-desk-tool ${muted ? 'mm-desk-tool--off' : ''}`} aria-pressed={!muted} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}>
        <MmIcon name={muted ? 'micOff' : 'mic'} size={18} />
        <span className="mm-desk-tool__label">{muted ? 'Unmute' : 'Mic'}</span>
        <span className="mm-desk-tool__chev" onClick={(e) => { e.stopPropagation(); setShowDevicePicker(true); }} role="presentation">▾</span>
      </button>
      <button type="button" onClick={toggleCamera} className={`mm-desk-tool ${cameraOff ? 'mm-desk-tool--off' : ''}`} aria-pressed={!cameraOff} aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
        <MmIcon name={cameraOff ? 'cameraOff' : 'camera'} size={18} />
        <span className="mm-desk-tool__label">Camera</span>
        <span className="mm-desk-tool__chev" onClick={(e) => { e.stopPropagation(); setShowDevicePicker(true); }} role="presentation">▾</span>
      </button>
      <button type="button" onClick={toggleFlip} className="mm-desk-tool" title={isMobile ? 'Switch camera' : 'Flip mirror'}>
        <MmIcon name="cameraFlip" size={18} />
        <span className="mm-desk-tool__label">Flip</span>
      </button>
      {PHASE_4_UNIQUE.liveCaptions && (
        <button
          type="button"
          onClick={() => unique.setCaptionsOn((v) => !v)}
          className={`mm-desk-tool ${unique.captionsOn ? 'mm-desk-tool--next' : ''}`}
          title="Toggle live captions panel"
        >
          CC
        </button>
      )}
      {isCreator && (
        <button
          type="button"
          onClick={() => (youtubeLive.isLive ? stopYoutubeLive() : setShowLiveModal(true))}
          className={`mm-desk-tool ${youtubeLive.isLive ? 'mm-desk-tool--rec-on' : ''}`}
          title={youtubeLive.isLive ? 'Stop YouTube live' : 'Go live on YouTube'}
        >
          <span className={`w-2 h-2 rounded-full ${youtubeLive.isLive ? 'bg-rose-500 animate-pulse' : 'bg-rose-500/60'}`} />
          {youtubeLive.isLive ? 'Live' : 'YouTube'}
        </button>
      )}
      {!isSidebarDesk && (
        <button type="button" onClick={scrollToChat} className="mm-desk-tool">
          <MmIcon name="chat" size={18} />
          <span className="mm-desk-tool__label">Chat</span>
        </button>
      )}
      <div className="hl-call-actions">
        <button type="button" onClick={status === 'connected' ? requestSkip : executeSkip} className="mm-desk-tool mm-desk-tool--next hl-call-skip" aria-keyshortcuts="Escape Escape ArrowRight">
          <MmIcon name="skip" size={18} />
          <span>Skip</span>
          <span className="hl-call-kbd" aria-hidden><kbd className="hl-kbd">Esc</kbd><kbd className="hl-kbd">Esc</kbd></span>
        </button>
        <button type="button" onClick={handleStop} className="mm-desk-tool mm-desk-tool--end hl-call-stop" aria-keyshortcuts="Escape">
          <MmIcon name="stop" size={18} />
          <span>Stop</span>
          <span className="hl-call-kbd" aria-hidden><kbd className="hl-kbd">Esc</kbd></span>
        </button>
      </div>
    </Wrapper>
    );
  };

  const renderDeskChatPanel = (sidebar = false) => {
    const chatReady = status === 'connected';
    const chatStatus = chatReady ? 'connected' : status === 'searching' ? 'searching' : null;
    const chatPlaceholder = chatReady
      ? 'Type a message...'
      : status === 'searching'
        ? 'Searching for a next user…'
        : 'Chat unlocks when matched';
    return (
    <div ref={chatPanelRef} className={`mm-desk-chat${sidebar ? ' mm-desk-chat--sidebar' : ''}`} id="video-chat-messages-wrap">
      {chatStatus && (
        <ChatMatchStatus
          className="mm-chat-match-status--desk"
          status={chatStatus}
          peerCountry={peer?.country}
          peerName={peer?.nickname}
          matchedInterests={chatReady ? sharedInterests : []}
        />
      )}
      {status === 'connected' && (
        <div className="px-3 pt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <CreatorVerifiedMark show={!!peer?.isCreator || !!peer?.creatorBadge} handle={peer?.creatorHandle} />
            <VideoTimeBadge session={videoSession} paymentsEnabled={videoPricing.enabled} />
          </div>
          <MatchConnectBar
            visible
            isCreator={!!isCreator}
            peerIsCreator={!!peer?.isCreator}
            peerHandle={peer?.creatorHandle}
            incoming={connectInvite}
            status={connectStatus}
            onInviteFriend={() => socket.emit('match-connect-request', { roomId: roomIdRef.current, kind: 'friend' })}
            onInviteFollow={() => socket.emit('match-connect-request', { roomId: roomIdRef.current, kind: 'follow-creator' })}
            onAccept={() => socket.emit('match-connect-response', { roomId: roomIdRef.current, from: connectInvite?.from, accepted: true })}
            onDecline={() => { socket.emit('match-connect-response', { roomId: roomIdRef.current, from: connectInvite?.from, accepted: false }); setConnectInvite(null); }}
            onReveal={() => socket.emit('creator:reveal-profile', { roomId: roomIdRef.current })}
          />
          {isCreator && <CreatorVideoStats stats={creatorStats} />}
        </div>
      )}
      <div className="mm-desk-chat__messages custom-scrollbar" id="video-chat-messages">
        {messages.filter((m) => !m.system || m.isIntro).map((m, i) => (
          <DeskChatBubble key={m.id || i} m={m} isMe={m.socketId === socket?.id} myCountry={chatMyCountry} peerCountry={chatPeerCountry} onViewCreator={setShowProfileHandle} />
        ))}
        {messages.filter((m) => !m.system || m.isIntro).length === 0 && (
          <div className="mm-desk-chat__empty">
            <span className="mm-desk-chat__empty-icon" aria-hidden>{chatReady ? '👋' : '💬'}</span>
            <p className="mm-desk-chat__empty-title">
              {chatReady ? 'Say hello and start the conversation 👋' : status === 'searching' ? 'Finding someone new…' : 'Waiting to connect'}
            </p>
            <p className="mm-desk-chat__empty-hint">{chatReady ? 'Messages are anonymous and disappear when the chat ends.' : 'Messages with your match will appear here'}</p>
            {chatReady && (
              <button type="button" className="hl-btn hl-btn--ghost hl-chat-wave" onClick={sendWave}>
                <MmIcon name="wave" size={16} /> Wave hello
              </button>
            )}
          </div>
        )}
        <div ref={chatEndRef} />
      </div>
      {strangerTyping && chatReady && (
        <div className="mm-desk-chat__typing">
          Stranger is typing…
          <span className="mm-desk-chat__typing-dots"><span /><span /><span /></span>
        </div>
      )}
      <div className="mm-desk-chat__input-row">
        <ChatInputWithEmoji
          value={input}
          onChange={handleInputChange}
          onSend={sendMsg}
          placeholder={chatPlaceholder}
          disabled={!chatReady}
          className="w-full"
          inputClassName="mm-desk-chat__input"
        />
      </div>
    </div>
    );
  };

  return (
    <div className={`${status === 'idle' ? 'hl-welcome-shell' : desktopLayout ? 'mm-desk-shell' : 'mm-mobile-shell'} h-[100dvh] min-h-0 flex flex-col text-white overflow-hidden font-sans select-none`}>
      {status === 'idle' ? (
        <>
          <MatchSuspendedNotice
            suspension={suspension}
            onAppeal={() => { try { window.open('mailto:support@helloooo.app?subject=Matching%20pause%20appeal', '_blank'); } catch { /* ignore */ } }}
            onBack={handleBack}
          />
          <VideoWelcome
            bindVideo={bindLocalVideo}
            hasPreview={!!localStream}
            mirror={mirrorLocalVideo}
            muted={muted}
            cameraOff={cameraOff}
            audioOnly={audioOnly}
            cameraError={cameraError}
            connected={connected}
            country={myCountry || country}
            regionMode={regionMode}
            onRegionChange={changeRegionMode}
            matchMode={matchMode}
            onMatchModeChange={changeMatchMode}
            interestTags={interestTags}
            selectedInterests={selectedInterests}
            onToggleInterest={toggleInterestTag}
            onToggleMute={toggleMute}
            onToggleCamera={toggleCamera}
            onOpenDevices={() => setShowDevicePicker(true)}
            onRetryCamera={retryMediaLocal}
            onStart={handleStart}
            onBack={handleBack}
            onOpenSettings={() => setShowSettings(true)}
            isPro={!!isPro}
            suspended={!!(suspension && now < suspension.until)}
          />
        </>
      ) : (
      <>
      {desktopLayout ? (
        <header className="mm-desk-header">
          <div className="hl-call-head">
            <HellooooBrand size="sm" className="hl-call-head__brand" />
            <div className="hl-call-head__status" role="status" aria-live="polite">
              {status === 'connected' ? (
                <>
                  <span className="hl-dot hl-dot--live" aria-hidden />
                  <strong>Connected with someone new <span aria-hidden>✨</span></strong>
                  {peer?.country && (
                    <span className="hl-call-head__chip">{countryToFlag(peer.country)} {peer.country}</span>
                  )}
                  {sharedInterests.length > 0 && (
                    <span className="hl-call-head__chip hl-call-head__chip--accent">You both like {sharedInterests.slice(0, 3).map((t) => `#${t}`).join(' ')}</span>
                  )}
                  <span className="hl-call-head__timer">{formatTimerLong(connectedSecs)}</span>
                  <MobSignalBars quality={connectionQuality} />
                </>
              ) : (
                <>
                  <span className="hl-dot hl-dot--search" aria-hidden />
                  <strong>{status === 'searching' ? 'Finding someone new…' : 'Waiting to connect…'}</strong>
                </>
              )}
            </div>
          </div>
          <div className="mm-desk-header__actions">
            <div className="mm-desk-layout-toggle" role="group" aria-label="Layout">
              <button
                type="button"
                className={`mm-desk-layout-btn${!isSidebarDesk ? ' mm-desk-layout-btn--active' : ''}`}
                onClick={() => setDeskLayout('horizontal')}
                title="Side-by-side panels, chat below"
                aria-label="Horizontal layout"
                aria-pressed={!isSidebarDesk}
              >
                <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                  <rect x="1" y="4" width="8" height="12" rx="1.5" opacity="0.9" />
                  <rect x="11" y="4" width="8" height="12" rx="1.5" opacity="0.9" />
                </svg>
              </button>
              <button
                type="button"
                className={`mm-desk-layout-btn${isSidebarDesk ? ' mm-desk-layout-btn--active' : ''}`}
                onClick={() => setDeskLayout('sidebar')}
                title="Stacked panels left, chat and controls right"
                aria-label="Vertical layout"
                aria-pressed={isSidebarDesk}
              >
                <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                  <rect x="1" y="2" width="7" height="7.5" rx="1.2" opacity="0.9" />
                  <rect x="1" y="10.5" width="7" height="7.5" rx="1.2" opacity="0.9" />
                  <rect x="10" y="2" width="9" height="16" rx="1.5" opacity="0.55" />
                </svg>
              </button>
            </div>
            <button type="button" className="mm-desk-icon-btn" onClick={() => setShowReportModal(true)} title="Safety" aria-label="Safety">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
            </button>
            <SettingsGearButton onClick={() => setShowSettings(true)} className="mm-desk-icon-btn" />
            <button type="button" className="mm-desk-icon-btn" onClick={() => setShowMoreMenu(true)} title="More options" aria-label="Menu">⋯</button>
          </div>
        </header>
      ) : (
      <header className="mm-mobile-header">
        <button type="button" className="mm-mobile-header__icon" onClick={() => setShowReportModal(true)} title="Safety" aria-label="Safety">
          <svg className="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
        </button>
        <div className="mm-mobile-header__brand">
          <img src="/favicon.svg" alt="Helloooo" className="mm-mobile-header__logo" />
          <div className="mm-mobile-header__titles">
            <HellooooBrand size="sm" className="mm-mobile-header__name" />
            {status === 'connected' ? (
              <span className="mm-mobile-header__status">
                <span className="mm-desk-dot mm-desk-dot--green" aria-hidden />
                Connected • {formatTimerLong(connectedSecs)}
                {PHASE_3_PRO.aiMoodDetection && moodEmoji && (
                  <span className="ml-1" title="Conversation mood">{moodEmoji}</span>
                )}
              </span>
            ) : (
              <span className="mm-mobile-header__status mm-mobile-header__status--muted">
                {status === 'searching' ? 'Looking for someone…' : status === 'idle' ? 'Ready to connect' : 'Video chat'}
              </span>
            )}
          </div>
        </div>
        <button type="button" className="mm-mobile-header__icon" aria-label={isSidebarDesk ? 'Switch to horizontal panels' : 'Switch to vertical panels'} title="Change video panel layout" onClick={() => { setDeskLayout(isSidebarDesk ? 'horizontal' : 'sidebar'); setChatCollapsed(false); }}>
          <span aria-hidden="true">{isSidebarDesk ? '↔' : '↕'}</span>
        </button>
        <SettingsGearButton onClick={() => setShowSettings(true)} className="mm-mobile-header__icon" />
        <button type="button" className="mm-mobile-header__icon" onClick={() => setShowMoreMenu(true)} title="More options" aria-label="Menu">⋯</button>
      </header>
      )}

      {status === 'connected' && p2pHealth !== 'good' && (
        <div
          className={`shrink-0 px-2 sm:px-4 py-2 flex flex-wrap items-center justify-center gap-2 text-[9px] sm:text-[10px] font-bold uppercase tracking-widest border-b ${p2pHealth === 'failed' ? 'bg-rose-500/15 border-rose-500/25 text-rose-100' : 'bg-amber-500/10 border-amber-500/25 text-amber-100'
            }`}
          role="status"
        >
          <span className="text-center">{p2pHealth === 'failed' ? 'Connection lost — try below or skip' : 'Unstable network'}</span>
          <button type="button" onClick={retryIce} className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25">
            Retry link
          </button>
          <button type="button" onClick={retryMediaLocal} className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25">
            Refresh camera
          </button>
        </div>
      )}

      {!desktopLayout && status !== 'connected' && (
      <div className="shrink-0 px-2 sm:px-3">
        <AdSlot slotKey="chat_banner" script={adScripts?.chat_banner} adsEnabled={adsEnabled} compact />
      </div>
      )}

      <MatchSuspendedNotice
        suspension={suspension}
        onAppeal={() => { try { window.open('mailto:support@helloooo.app?subject=Matching%20pause%20appeal', '_blank'); } catch { /* ignore */ } }}
        onBack={handleBack}
      />

      <VideoSessionBanners
        showSafetyNudge={showSafetyNudge}
        onDismissSafety={dismissSafetyNudge}
        peerRecording={peerRecording}
        showStayConnected={showStayConnected && goodVibesMatch && peer?.isCreator}
        onStayConnected={() => { setShowStayConnected(false); }}
        onDismissStayConnected={() => setShowStayConnected(false)}
        matchedInterests={status === 'connected' ? sharedInterests : []}
      />

      <main className={desktopLayout ? 'mm-desk-main' : `mm-mobile-main ${status !== 'connected' ? 'mm-mobile-main--solo' : ''} ${status === 'connected' && !chatCollapsed ? 'mm-mobile-main--chat-open' : ''}`}>
        {desktopLayout ? (
          <div className={`mm-desk-card${isSidebarDesk ? ' mm-desk-card--sidebar' : ''}`}>
            <div className={`mm-desk-body${isSidebarDesk ? ' mm-desk-body--sidebar' : ''}`}>
              <div className={`mm-desk-media${isSidebarDesk ? ' mm-desk-media--sidebar' : ''}`}>
                <div className={isSidebarDesk ? 'mm-desk-video-col' : 'mm-desk-video-row'}>
              <div className="mm-desk-pane">
                <div className="mm-desk-pane__tag mm-desk-pane__tag--you">
                  <span className="mm-desk-dot mm-desk-dot--green" aria-hidden /> You
                  {muted && <MmIcon name="micOff" size={13} aria-label="Muted" />}
                  {cameraOff && <MmIcon name="cameraOff" size={13} aria-label="Camera off" />}
                </div>
                <VideoWatermark />
                {status === 'idle' && cameraError && !localStream && <AudioOnlyFallback nickname={nickname} micBlocked={micBlocked} onRetryCamera={retryMediaLocal} onAudioOnly={continueAudioOnly} />}
                <video
                  ref={bindLocalVideo}
                  autoPlay
                  muted
                  playsInline
                  className={`${mirrorLocalVideo ? '-scale-x-100' : ''} ${cameraOff ? 'opacity-30' : ''}`}
                  style={{ filter: isCreator && activeFilter !== 'none' ? activeFilter : 'none' }}
                />
                {(status === 'searching' || status === 'idle') && (audioOnly || cameraError || !localStream) && (
                  <div className="mm-desk-preview-fallback" aria-hidden>
                    <span>{String(nickname || 'You').trim().slice(0, 1).toUpperCase() || 'Y'}</span>
                    <p>You</p>
                  </div>
                )}
                {status === 'idle' && (
                  <div className="mm-desk-pane__placeholder">
                    <p className="text-sm font-semibold text-white/80 mb-3">Ready to chat?</p>
                    <button type="button" onClick={handleStart} disabled={!connected} className="mm-omegle-btn-new disabled:opacity-40">Start</button>
                  </div>
                )}
              </div>
              <div
                className="mm-desk-pane"
                ref={remoteStageRef}
              >
                <div className="mm-desk-pane__tag mm-desk-pane__tag--stranger">
                  <span className="mm-desk-dot mm-desk-dot--blue" aria-hidden />
                  {status === 'connected' && peer?.country ? <span aria-hidden>{countryToFlag(peer.country)}</span> : null}
                  Stranger
                  {status === 'connected' && strangerCameraOff && <MmIcon name="cameraOff" size={13} aria-label="Camera off" />}
                </div>
                {status === 'connected' && (
                  <div className="hl-pane-tools">
                    <MobSignalBars quality={connectionQuality} />
                    <button type="button" className="hl-pane-tool" onClick={toggleRemoteFullscreen} aria-label="Fullscreen video" title="Fullscreen">
                      <MmIcon name="fullscreen" size={16} />
                    </button>
                  </div>
                )}
                <VideoWatermark />
                {status === 'searching' && (
                  <VideoMatchmakingStage
                    hasPreview={false}
                    nickname={nickname}
                    tags={(selectedInterests.length ? selectedInterests : interestTags).slice(0, 6)}
                    cameraNotice=""
                    onCancel={handleStop}
                  />
                )}
                {status === 'idle' && (
                  <div className="mm-desk-pane__placeholder">
                    <p className="text-sm font-semibold text-white/50">Waiting for you to start</p>
                  </div>
                )}
                {status === 'connected' && (
                  <>
                    {connectPhase !== 'video' && (
                      <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-[2px]">
                        <VideoSearchingOverlay
                          label="Searching…"
                          sublabel="Almost connected"
                        />
                      </div>
                    )}
                    <RemoteVideoComponent stream={peer?.stream} muted={mutedStranger} strangerFilter={strangerFilter} strangerBlur={strangerBlur || (!unique.consentComplete && autoStrangerBlur)} />
                    <StrangerRevealOverlay show={showStrangerReveal && (strangerBlur || !unique.consentComplete) && !unique.consentComplete} onReveal={() => { revealStranger(); unique.markReady(); }} />
                    <FloatingVideoReactions reactions={localReactions} />
                    {strangerCameraOff && (
                      <div className="mm-desk-pane__placeholder">
                        <span className="text-xs text-white/50 uppercase tracking-wider">Camera off</span>
                      </div>
                    )}
                    <ConsentSessionGate
                      visible={PHASE_4_UNIQUE.mutualConsent && !unique.consentComplete}
                      partnerReady={unique.partnerReady}
                      totalPartners={unique.totalPartners}
                      topicContract={topicContract}
                      conversationMode={conversationMode}
                      modePrompt={unique.modePrompt}
                      onReady={unique.markReady}
                      onAudioReady={unique.markAudioIntroReady}
                      audioIntroDone={unique.audioIntroComplete}
                      aiOnline={unique.aiOnline}
                    />
                  </>
                )}
                {status !== 'connected' && status !== 'searching' && status !== 'idle' && (
                  <div className="mm-desk-pane__placeholder">
                    <p className="text-xs text-white/40">Waiting for match…</p>
                  </div>
                )}
              </div>
                </div>
              </div>
              {PHASE_4_UNIQUE.liveCaptions && unique.captionsOn && !isSidebarDesk && (
                <LiveCaptionsPanel
                  caption={unique.caption}
                  enabled={unique.captionsOn}
                  onToggle={() => unique.setCaptionsOn(false)}
                />
              )}
              {isSidebarDesk && (
                <div className="mm-desk-sidebar">
                  {renderDeskChatPanel(true)}
                  {renderDeskToolbar('mm-desk-toolbar--inline')}
                </div>
              )}
            </div>
            {!isSidebarDesk && renderDeskChatPanel(false)}
          </div>
        ) : (
          <>
          <div
            ref={remoteStageRef}
            className={`mm-mobile-video ${status !== 'connected' ? 'mm-mobile-video--solo' : ''} ${status === 'connected' && !chatCollapsed ? 'mm-mobile-video--split' : ''} ${status === 'connected' && chatCollapsed ? 'mm-mobile-video--immersive' : ''}`}
          >
            {status === 'idle' && (
              <div className="mm-omegle-idle">
                {cameraError && (
                  <div className="mb-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs text-center max-w-xs">
                    {cameraError}
                  </div>
                )}
                <p className="text-sm font-semibold text-white/90 mb-2">Ready to meet someone new?</p>
                <p className="text-xs text-white/45 mb-6 text-center max-w-xs">Allow camera access, then start. You can skip anytime.</p>
                <div className="flex flex-wrap gap-2 justify-center max-w-sm mb-6">
                  {interestTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleInterestTag(tag)}
                      className={`px-3 py-1 rounded-full text-[10px] font-bold border transition-colors ${selectedInterests.includes(tag) ? 'bg-emerald-600/90 border-emerald-500 text-white' : 'bg-white/5 border-white/15 text-white/45 hover:border-white/30'}`}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={handleStart} disabled={!connected} className="mm-omegle-btn-new disabled:opacity-40 disabled:cursor-not-allowed">
                  Start
                </button>
              </div>
            )}
            {status === 'idle' && (
              <>
                {cameraError && !localStream && <AudioOnlyFallback nickname={nickname} micBlocked={micBlocked} onRetryCamera={retryMediaLocal} onAudioOnly={continueAudioOnly} />}
                <video
                  ref={bindLocalVideo}
                  autoPlay
                  muted
                  playsInline
                  className={`absolute inset-0 w-full h-full object-cover ${mirrorLocalVideo ? '-scale-x-100' : ''} ${cameraOff ? 'opacity-30' : ''}`}
                  style={{ filter: isCreator && activeFilter !== 'none' ? activeFilter : 'none' }}
                />
              </>
            )}
            {status === 'searching' && (
              <VideoMatchmakingStage
                bindVideo={bindLocalVideo}
                hasPreview={!!localStream && !cameraError && !audioOnly}
                mirror={mirrorLocalVideo}
                cameraOff={cameraOff}
                videoFilter={isCreator && activeFilter !== 'none' ? activeFilter : 'none'}
                nickname={nickname}
                tags={(selectedInterests.length ? selectedInterests : interestTags).slice(0, 6)}
                cameraNotice={(cameraError || audioOnly || !localStream) ? (cameraError || 'Camera unavailable — matching in audio-only mode') : ''}
                onRetryCamera={retryMediaLocal}
                onCancel={handleStop}
              />
            )}
            {status === 'connected' && (
              <div className={`mm-mobile-video-stage ${!chatCollapsed ? 'mm-mobile-video-stage--split' : ''} ${!isSidebarDesk && !chatCollapsed ? 'mm-mobile-video-stage--horizontal' : ''}`}>
                {connectPhase !== 'video' && (
                  <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-[2px]">
                    <VideoSearchingOverlay
                      label="Searching…"
                      sublabel="Almost connected"
                    />
                  </div>
                )}
                <SecurityShield />
                {isRecording && <RecordingIndicator />}
                {youtubeLive.isLive && isCreator && (
                  <div className="absolute top-3 left-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/90 text-white text-[10px] font-black uppercase tracking-widest">
                    <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                    Live on YouTube
                  </div>
                )}
                <div className="mm-mobile-remote-pane">
                  <div className="h-full relative overflow-hidden">
                    <RemoteVideoComponent stream={peer?.stream} muted={mutedStranger} strangerFilter={strangerFilter} strangerBlur={strangerBlur || (!unique.consentComplete && autoStrangerBlur)} />
                    <FloatingVideoReactions reactions={localReactions} />
                    <StrangerRevealOverlay show={showStrangerReveal && (strangerBlur || !unique.consentComplete) && !unique.consentComplete} onReveal={() => { revealStranger(); unique.markReady(); }} />
                    {PHASE_4_UNIQUE.liveCaptions && (
                      <LiveCaptionsBar caption={unique.caption} enabled={unique.captionsOn} onToggle={() => unique.setCaptionsOn((v) => !v)} />
                    )}
                  </div>
                  {strangerCameraOff && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/70 z-20">
                      <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">Stranger&apos;s camera is off</span>
                    </div>
                  )}
                </div>
                <div className="mm-mobile-local-pane" aria-hidden={chatCollapsed}>
                  <video
                    ref={bindLocalSplitVideo}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${mirrorLocalVideo ? '-scale-x-100' : ''} ${cameraOff ? 'opacity-30' : ''}`}
                    style={{ filter: isCreator && activeFilter !== 'none' ? activeFilter : 'none' }}
                  />
                  <div className="mm-mobile-pip__footer">
                    <span>You</span>
                    <MobSignalBars quality={connectionQuality} />
                  </div>
                  {isCreator && filterTimer > 0 && (
                    <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[7px] font-black uppercase">FX</div>
                  )}
                </div>
                <ConsentSessionGate
                  visible={PHASE_4_UNIQUE.mutualConsent && !unique.consentComplete}
                  partnerReady={unique.partnerReady}
                  totalPartners={unique.totalPartners}
                  topicContract={topicContract}
                  conversationMode={conversationMode}
                  modePrompt={unique.modePrompt}
                  onReady={unique.markReady}
                  onAudioReady={unique.markAudioIntroReady}
                  audioIntroDone={unique.audioIntroComplete}
                  aiOnline={unique.aiOnline}
                />
                <div className="mm-mobile-pip" aria-hidden={!chatCollapsed}>
                  <video
                    ref={bindLocalVideo}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${mirrorLocalVideo ? '-scale-x-100' : ''} ${cameraOff ? 'opacity-30' : ''}`}
                    style={{ filter: isCreator && activeFilter !== 'none' ? activeFilter : 'none' }}
                  />
                  <div className="mm-mobile-pip__footer">
                    <span>You</span>
                    <MobSignalBars quality={connectionQuality} />
                  </div>
                  {isCreator && filterTimer > 0 && (
                    <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-amber-500 text-black text-[7px] font-black uppercase">FX</div>
                  )}
                </div>
              </div>
            )}
          </div>


          {status === 'connected' && (
            <div ref={chatPanelRef} className={`mm-mobile-chat ${chatCollapsed ? 'mm-mobile-chat--collapsed' : ''}`} id="video-chat-messages-wrap">
              <button type="button" className="mm-mobile-chat__head" onClick={() => setChatCollapsed((c) => !c)} aria-expanded={!chatCollapsed}>
                <span className="mm-mobile-chat__handle" aria-hidden />
                <span className="mm-mobile-chat__title">
                  <svg className="w-3.5 h-3.5 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" /></svg>
                  Chat
                  {chatUnread > 0 && chatCollapsed && (
                    <span className="mm-mobile-chat__badge">{chatUnread > 9 ? '9+' : chatUnread}</span>
                  )}
                </span>
                <span className={`mm-mobile-chat__chev ${chatCollapsed ? '' : 'mm-mobile-chat__chev--open'}`} aria-hidden>⌄</span>
              </button>
              {!chatCollapsed && (
                <>
                  <div className="mm-mobile-chat__messages custom-scrollbar" id="video-chat-messages">
                    {messages.filter((m) => !m.system || m.isIntro).length === 0 && (
                      <div className="hl-mobile-chat-empty">
                        <p>Say hello and start the conversation 👋</p>
                        <button type="button" className="hl-btn hl-btn--ghost hl-chat-wave" onClick={sendWave}><MmIcon name="wave" size={16} /> Wave hello</button>
                      </div>
                    )}
                    {messages.filter((m) => !m.system || m.isIntro).map((m, i) => (
                      <MobChatBubble key={m.id || i} m={m} isMe={m.socketId === socket?.id} myCountry={chatMyCountry} peerCountry={chatPeerCountry} onViewCreator={setShowProfileHandle} />
                    ))}
                    <div ref={chatEndRef} />
                  </div>
                  {strangerTyping && (
                    <div className="mm-mobile-chat__typing">
                      Stranger is typing
                      <span className="mm-desk-chat__typing-dots"><span /><span /><span /></span>
                    </div>
                  )}
                  <div className="mm-mobile-chat__input-row">
                    {(status === 'connected' || status === 'searching') && (
                      <ChatMatchStatus
                        className="mm-chat-match-status--mobile w-full mb-1"
                        status={status === 'connected' ? 'connected' : 'searching'}
                        peerCountry={peer?.country}
                        peerName={peer?.nickname}
                      />
                    )}
                    <ChatInputWithEmoji
                      value={input}
                      onChange={handleInputChange}
                      onSend={sendMsg}
                      placeholder={status === 'connected' ? 'Type a message...' : 'Searching for a next user…'}
                      disabled={status !== 'connected'}
                      showVoice={PHASE_2.voiceMessages}
                      onVoiceMessage={handleVoiceMessage}
                      className="mm-mobile-chat__input-comp"
                      inputClassName="mm-mobile-chat__input-field"
                    />
                  </div>
                </>
              )}
            </div>
          )}
          </>
        )}
      </main>

      {desktopLayout && !isSidebarDesk ? (
        renderDeskToolbar()
      ) : desktopLayout ? null : (
      <footer className="mm-mobile-bar">
        <button type="button" onClick={toggleMute} className={`mm-mobile-bar__item ${muted ? 'mm-mobile-bar__item--off' : ''}`}>
          <span className="mm-mobile-bar__icon mm-mobile-bar__icon--green">
            <MmIcon name={muted ? 'micOff' : 'mic'} size={18} />
          </span>
          <span className="mm-mobile-bar__label">Mic</span>
        </button>
        <button type="button" onClick={toggleCamera} className={`mm-mobile-bar__item ${cameraOff ? 'mm-mobile-bar__item--off' : ''}`}>
          <span className="mm-mobile-bar__icon mm-mobile-bar__icon--green">
            <MmIcon name={cameraOff ? 'cameraOff' : 'camera'} size={18} />
          </span>
          <span className="mm-mobile-bar__label">Camera</span>
        </button>
        <button type="button" onClick={toggleFlip} className="mm-mobile-bar__item" title="Flip camera">
          <span className="mm-mobile-bar__icon mm-mobile-bar__icon--green">
            <MmIcon name="cameraFlip" size={18} />
          </span>
          <span className="mm-mobile-bar__label">Flip</span>
        </button>
        <button
          type="button"
          onClick={scrollToChat}
          className={`mm-mobile-bar__item ${status === 'connected' && !chatCollapsed ? 'mm-mobile-bar__item--active' : ''}`}
          disabled={status !== 'connected'}
        >
          <span className="mm-mobile-bar__icon mm-mobile-bar__icon--blue relative">
            <MmIcon name="chat" size={18} />
            {chatUnread > 0 && status === 'connected' && (
              <span className="mm-mobile-bar__badge">{chatUnread > 9 ? '9+' : chatUnread}</span>
            )}
          </span>
          <span className="mm-mobile-bar__label">Chat</span>
        </button>
        <button
          type="button"
          onClick={status === 'idle' ? handleStart : status === 'searching' ? handleStop : requestSkip}
          disabled={status === 'idle' && !connected}
          className="mm-mobile-bar__item mm-mobile-bar__item--next"
        >
          <span className="mm-mobile-bar__icon mm-mobile-bar__icon--green">
            <MmIcon name="skip" size={18} />
          </span>
          <span className="mm-mobile-bar__label">{status === 'idle' ? 'Start' : status === 'searching' ? 'Cancel' : 'Skip'}</span>
        </button>
        <button type="button" onClick={status === 'idle' ? handleBack : handleStop} className="mm-mobile-bar__item mm-mobile-bar__item--end">
          <span className="mm-mobile-bar__icon mm-mobile-bar__icon--red">
            <MmIcon name="stop" size={18} />
          </span>
          <span className="mm-mobile-bar__label">{status === 'idle' ? 'Back' : 'Stop'}</span>
        </button>
      </footer>
      )}

      </>
      )}

      <ReportSafetyModal
        open={showReportModal}
        onClose={() => setShowReportModal(false)}
        onSubmit={submitSafetyReport}
        title="Report (anonymous)"
      />

      {toast && !(status === 'searching' && /camera unavailable/i.test(String(toast))) && (
        <div className="mm-video-toast" role="status">
          {toast}
        </div>
      )}

      {active3dEmoji && (
        <div className="pointer-events-none fixed inset-0 z-[300] flex items-center justify-center overflow-hidden bg-black/40 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 animate-3d-emoji-pop">
            <picture className="drop-shadow-[0_0_80px_rgba(255,255,255,0.3)]">
              <source srcSet={active3dEmoji.emoji?.url} type="image/webp" />
              <img src={active3dEmoji.emoji?.url} className="w-[180px] h-[180px] sm:w-[300px] sm:h-[300px]" alt="3D reaction" />
            </picture>
            <div className="bg-amber-500/90 text-black px-6 py-2 rounded-full font-black text-sm uppercase tracking-widest shadow-2xl">
              {active3dEmoji.nickname || 'Someone'} sent a reaction!
            </div>
          </div>
        </div>
      )}

      {isCreator && showEmojiPicker && (
        <div className="fixed bottom-24 right-4 sm:right-0 sm:mr-4 z-[150] p-4 rounded-2xl bg-realm-surface border border-violet-500/15 shadow-2xl shadow-violet-950/30 shrink-0 w-[300px] animate-fade-in-up">
          <div className="flex items-center justify-between mb-3 border-b border-violet-500/10 pb-2">
            <h3 className="text-xs font-black uppercase text-amber-500 tracking-wider">Big Emojis</h3>
            <span className="text-[10px] font-bold text-white/50 bg-black/40 px-2 py-0.5 rounded">5 Nuts</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {EMOJIS_3D.map(e => (
              <button key={e.char} onClick={() => send3dEmoji(e)} className="aspect-square rounded-xl bg-white/5 hover:bg-amber-500/20 hover:scale-110 flex flex-col items-center justify-center text-2xl transition-all border border-transparent hover:border-amber-500/30 group">
                <span className="group-hover:animate-bounce">{e.char}</span>
                <span className="text-[8px] text-white/30 group-hover:text-amber-500/80 mt-1 uppercase font-bold">{e.label || 'Send'}</span>
              </button>
            ))}
          </div>
          {coins < 5 && <div className="mt-3 text-[10px] text-center text-rose-400 font-medium bg-rose-500/10 py-1 rounded">Not enough Nuts!</div>}
        </div>
      )}
      {/* Coin History Modal */}
      {showCoinHistory && (
        <div className="absolute inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-realm-surface border border-violet-500/15 rounded-2xl p-6 shadow-2xl shadow-violet-950/25 flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center mb-4 border-b border-violet-500/10 pb-2">
              <h3 className="text-sm font-black uppercase tracking-widest text-amber-500">🪙 Coin History</h3>
              <button onClick={() => setShowCoinHistory(false)} className="text-white/40 hover:text-white">✕</button>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0 space-y-2 pr-2">
              {(history || []).length === 0 ? (
                <p className="text-center text-xs text-white/40 my-8">No transaction history yet.</p>
              ) : (
                (history || []).map((h) => (
                  <div key={h.id} className="flex justify-between items-center p-3 rounded-xl bg-white/5">
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-white/90">{h.reason}</span>
                      <span className="text-[10px] text-white/40">{new Date(h.date).toLocaleString()}</span>
                    </div>
                    <span className={`text-sm font-bold ${h.amount > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {h.amount > 0 ? '+' : ''}{h.amount}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Premium Video Filters Modal */}
      {isCreator && showFilterMenu && (
        <div className="absolute inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-[280px] bg-realm-surface border border-violet-500/15 rounded-2xl p-6 shadow-2xl shadow-violet-950/25 flex flex-col gap-4">
            <div className="flex justify-between items-center border-b border-violet-500/10 pb-2">
              <h3 className="text-sm font-black uppercase tracking-widest text-violet-400 flex items-center gap-2"><span className="text-amber-500">🪙</span> Simple Filters</h3>
              <button onClick={() => setShowFilterMenu(false)} className="text-white/40 hover:text-white">✕</button>
            </div>
            <p className="text-[10px] text-white/40 text-center leading-relaxed">
              Effects cost <strong className="text-amber-500">15 Nuts</strong> for 1 minute. Normal filters are always free.
            </p>
            <div className="grid grid-cols-2 gap-2 mt-2">
              {VIDEO_FILTERS.map(f => (
                <button
                  key={f.id}
                  onClick={() => handleFilterSelect(f.id)}
                  className={`py-3 rounded-xl border text-xs font-bold transition-all ${activeFilter === f.id ? 'bg-violet-500 border-violet-500 text-white shadow-lg' : 'bg-white/5 border-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showProfileHandle && (
        <div className="mm-modal-overlay z-[1000]">
          <button type="button" className="absolute inset-0 h-full w-full cursor-default bg-[#07040D]" onClick={() => setShowProfileHandle(null)} aria-label="Close profile" />
          <div className="relative animate-in-zoom">
            <CreatorProfilePopup handle={showProfileHandle} onClose={() => setShowProfileHandle(null)} />
          </div>
        </div>
      )}

      {PHASE_4_UNIQUE.dataSaverHud && status === 'connected' && (
        <div className="shrink-0 px-3 py-1 flex justify-between items-center border-b border-white/5 bg-black/20">
          <DataSaverHud bytesEstimate={unique.bytesEstimate} ultraLow={ultraLow} onToggleUltra={() => { setUltraLow((u) => !u); setLowBandwidth((b) => !b); setAutoBandwidth(false); }} />
          {PHASE_4_UNIQUE.calmMode && <CalmModeToggle enabled={calmMode} onToggle={() => setCalmMode((c) => !c)} />}
        </div>
      )}
      <VideoMoreSheet
        open={showMoreMenu}
        onClose={() => setShowMoreMenu(false)}
        isMobile={isMobile}
        essentialOnly
        isTranslatorActive={isTranslatorActive}
        onToggleTranslate={() => setIsTranslatorActive((v) => !v)}
        onOpenDevices={() => setShowDevicePicker(true)}
        onToggleBandwidth={cycleBandwidth}
        autoBandwidth={autoBandwidth}
        lowBandwidth={lowBandwidth}
        onToggleAutoBlur={() => {
          const next = !autoStrangerBlur;
          setAutoStrangerBlur(next);
          localStorage.setItem('mm_auto_stranger_blur', next ? '1' : '0');
        }}
        autoStrangerBlur={autoStrangerBlur}
        onToggleFaceBlur={() => {
          setFaceBlur((prev) => {
            const next = !prev;
            try { localStorage.setItem('mm_face_blur', next ? '1' : '0'); } catch { /* ignore */ }
            return next;
          });
        }}
        faceBlur={faceBlur}
        faceBlurLoading={faceBlurLoading}
      />
      <DevicePickerSheet
        open={showDevicePicker}
        onClose={() => setShowDevicePicker(false)}
        videoDevices={videoDevices}
        audioDevices={audioDevices}
        selectedVideoId={selectedVideoDeviceId}
        selectedAudioId={selectedAudioDeviceId}
        onSelectVideo={(id) => { setSelectedVideoDeviceId(id); localStorage.setItem('mm_videoDeviceId', id); }}
        onSelectAudio={switchAudioDevice}
      />
      <TipCreatorModal open={showTipModal} onClose={() => setShowTipModal(false)} onTip={sendTip} balance={balance} creatorName={peer?.nickname} />
      {isCreator && (
        <CreatorLiveModal
          open={showLiveModal}
          onClose={() => setShowLiveModal(false)}
          isLive={youtubeLive.isLive}
          onStart={startYoutubeLive}
          onStop={() => { stopYoutubeLive(); setShowLiveModal(false); }}
        />
      )}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
      <SkipProSheet
        open={showSkipSheet}
        onClose={() => setShowSkipSheet(false)}
        onSkip={executeSkip}
        isPro={isPro || subscription === 'pro'}
        partnerName={peer?.nickname || 'stranger'}
        partnerUserId={peer?.userId}
        userCountry={country}
        onActivated={() => window.location.reload()}
        pricing={videoPricing}
      />
      <VideoSessionPausedOverlay
        open={sessionPaused && videoPricing.enabled && status === 'connected'}
        pricing={videoPricing}
        onExtend={() => socket.emit('video:extend-session', { roomId: roomIdRef.current })}
        onUnlimited={() => socket.emit('video:extend-session', { roomId: roomIdRef.current, unlimited: true })}
        onKeepText={() => setSessionPaused(false)}
      />
      {needCoins && (
        <div className="mm-need-coins" role="status">
          <p>{needCoins.message || 'Not enough Nuts for that option.'}</p>
          {needCoins.canContinueFree && (
            <button
              type="button"
              className="mm-need-coins-free"
              onClick={() => {
                setNeedCoins(null);
                executeSkip({ matchCountryOnly: false, matchRegionOnly: false, matchGender: '', reconnectToUserId: null });
              }}
            >
              Search anyone for free
            </button>
          )}
          <button type="button" className="mm-need-coins-free" onClick={() => setNeedCoins(null)}>Dismiss</button>
        </div>
      )}
    </div>
  );
}

function RemoteVideoComponent({ stream, muted, strangerFilter, strangerBlur }) {
  const ref = useRef(null);
  const [streamTick, setStreamTick] = useState(0);
  const streamLive = hasPlayableVideo(stream);

  useEffect(() => {
    if (!stream) return undefined;
    const bump = () => setStreamTick((t) => t + 1);
    const tracks = stream.getTracks();
    tracks.forEach((t) => {
      t.addEventListener('ended', bump);
      t.addEventListener('mute', bump);
      t.addEventListener('unmute', bump);
    });
    stream.addEventListener('addtrack', bump);
    stream.addEventListener('removetrack', bump);
    return () => {
      tracks.forEach((t) => {
        t.removeEventListener('ended', bump);
        t.removeEventListener('mute', bump);
        t.removeEventListener('unmute', bump);
      });
      stream.removeEventListener('addtrack', bump);
      stream.removeEventListener('removetrack', bump);
    };
  }, [stream]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return undefined;
    const detach = attachStreamToVideo(el, stream);
    const resume = () => {
      if (el.paused) el.play?.().catch(() => { });
    };
    window.addEventListener('pointerdown', resume, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', resume);
      detach?.();
    };
  }, [stream, streamTick]);

  if (!stream) {
    return (
      <>
        <VideoLogoPlaceholder label="Connecting…" compact />
        <VideoWatermark />
      </>
    );
  }

  return (
    <>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted}
        className="absolute inset-0 w-full h-full object-cover -scale-x-100 transition-all duration-300"
        style={{
          backgroundColor: '#000',
          filter: strangerBlur && strangerFilter === 'none' ? 'blur(20px)' : (strangerFilter !== 'none' ? strangerFilter : 'none'),
        }}
      />
      {!streamLive && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40 pointer-events-none">
          <span className="text-[10px] font-black uppercase tracking-widest text-white/70">Connecting…</span>
        </div>
      )}
      <VideoWatermark />
    </>
  );
}
