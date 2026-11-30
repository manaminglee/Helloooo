/**
 * GroupVideoRoom – Up to 4 anonymous users in a video room
 * Premium 2x2 grid layout, Multi-way call, side chat panel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { VideoLogoPlaceholder, VideoWatermark } from './VideoPanelChrome';
import { HellooooBrand } from './HellooooBrand';
import { useIceServers } from '../hooks/useIceServers';
import { API_BASE } from '../config/apiBase';
import { nextMsgId } from '../utils/uniqueId';
import {
  MatchStatusLine, isMatchStatus, searchingMessage, connectedMessage, leftMessage,
} from './MatchStatusLine';
import { CoinBadge } from './CoinBadge';
import { GiftDrawer } from './GiftDrawer';
import { ReportSafetyModal } from './ReportSafetyModal';
import { ensureNotifyPermission, notifyIfBackground } from '../utils/browserNotify';
import { playConnectSound, playMessageSound, playDisconnectSound, playWaveSound } from '../utils/sounds';
import { mmDebug } from '../utils/mmDebug';
import { attachStreamToVideo, hasPlayableVideo, mergeTrackIntoStream, releaseMediaStream } from '../utils/webrtcMedia';
import { createGroupGridCapture, pickRecorderMimeType } from '../utils/groupGridCapture';
import { useYoutubeLive } from '../hooks/useYoutubeLive';
import { useLiveKitGroup } from '../hooks/useLiveKitGroup';
import { useFaceBlurStream } from '../hooks/useFaceBlurStream';
import { replaceOutgoingVideoTracks } from '../utils/replaceOutgoingVideoTracks';
import { MiniChatGameModal } from './MiniChatGamePanel';
import { CreatorLiveModal } from './CreatorLiveModal';
import { PHASE_2, PHASE_3_PRO, PHASE_4_UNIQUE } from '../constants/features';
import { useUniqueSession } from '../hooks/useUniqueSession';
import { useAdminMonitorFrames } from '../hooks/useAdminMonitorFrames';
import { useNetworkRecovery } from '../hooks/useNetworkRecovery';
import { MatchSuspendedNotice } from './MatchSuspendedNotice';
import { useVideoPricing, priceLabel } from '../hooks/useVideoPricing';
import { CreatorVerifiedMark } from './VideoSessionUI';
import { spendCoins } from '../utils/spendCoins';
import { MmIcon } from './icons/MmIcon';
import { InfoSheet } from './video/VideoInfoSheets';
import { PremiumSheet } from './video/PremiumSheet';
import '../styles/video-overhaul.css';
import { CountryFlag } from './CountryFlag';
import { countryName } from '../utils/countryFlag';
import {
  AiStatusPill,
  CalmModeToggle,
  CoOpStreakBadge,
  NvidiaCopilotToast,
  TrustScoreChip,
} from './unique/UniqueSessionUI';
import {
  ConversationRatingModal,
  DevicePickerSheet,
  FloatingVideoReactions,
  TipCreatorModal,
  useChatSwipeCollapse,
  VideoMoreSheet,
  VideoReactionBar,
} from './VideoSessionUI';
import { CreatorProfilePopup } from './CreatorProfilePopup';
import { useMessageTtl, formatTtl } from '../hooks/useMessageTtl';
import { formatNuts } from '../utils/formatNuts';

const ICEBREAKERS = [
  "What's your favorite movie?",
  "If you could travel anywhere, where?",
  "What music are you into?",
  "Any cool hobbies?",
  "What's something interesting about you?"
];

function MessageSpark({ x, y }) {
  const [active, setActive] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setActive(false), 800);
    return () => clearTimeout(t);
  }, []);
  if (!active) return null;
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

function RecordingIndicator() {
  return (
    <div className="absolute top-4 left-4 z-[100] flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-600/20 border border-rose-500/30 backdrop-blur-md animate-pulse">
      <div className="w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_#FF5E5B]" />
      <span className="text-[9px] font-black uppercase tracking-[0.2em] text-rose-400">Recording</span>
    </div>
  );
}

function formatChatTime(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

function avatarColor(name = '') {
  const hues = [220, 260, 200, 330, 280, 190];
  let h = 0;
  for (let i = 0; i < name.length; i++) h += name.charCodeAt(i);
  return hues[h % hues.length];
}

function GroupChatFadeNotice({ text, noticeKey }) {
  if (!text) return null;
  return (
    <div key={noticeKey} className="mm-group-chat-fade-notice" role="status">
      {text}
    </div>
  );
}

function GroupDeskChatRow({ m, isMe }) {
  const timeLeft = useMessageTtl(m);
  if (isMatchStatus(m)) return <MatchStatusLine m={m} />;
  if (m.system) {
    return (
      <div className="mm-group-desk-chat__system">{m.text}</div>
    );
  }
  if (timeLeft <= 0) return null;
  const name = isMe ? 'You' : 'Stranger';
  const initial = (m.socketId || 'S').charAt(0).toUpperCase();
  return (
    <div className={`mm-group-desk-chat__msg ${isMe ? 'mm-group-desk-chat__msg--me' : ''}`}>
      {!isMe && (
        <div
          className="mm-group-desk-chat__avatar"
          style={{ background: `hsl(${avatarColor(m.socketId || 'S')} 55% 42%)` }}
          aria-hidden
        >
          {initial}
        </div>
      )}
      <div className="mm-group-desk-chat__bubble-wrap">
        <div className="mm-group-desk-chat__meta">
          <span className="mm-group-desk-chat__name">{name}</span>
          {m.ts && <span className="mm-group-desk-chat__time">{formatChatTime(m.ts)}</span>}
          <span className={`mm-desk-bubble__ttl ${timeLeft <= 10 ? 'mm-desk-bubble__ttl--warn' : ''}`}>{formatTtl(timeLeft)}</span>
        </div>
        <div className={`mm-group-desk-chat__bubble ${isMe ? 'mm-group-desk-chat__bubble--me' : ''}`}>
          {m.text}
        </div>
      </div>
    </div>
  );
}

function DeskSignalBars({ level = 4 }) {
  return (
    <span className="mm-group-desk-signal" aria-hidden>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`mm-group-desk-signal__bar ${i <= level ? 'mm-group-desk-signal__bar--on' : ''}`} style={{ height: `${0.35 + i * 0.22}rem` }} />
      ))}
    </span>
  );
}

function TileMicIcon({ muted }) {
  if (muted) {
    return (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
      </svg>
    );
  }
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
    </svg>
  );
}

function normalizeQuality(q) {
  if (q === 'excellent' || q === 'good') return 'good';
  if (q === 'fair') return 'fair';
  if (q === 'poor' || q === 'lost') return 'poor';
  return 'unknown';
}

function TileSignal({ quality }) {
  const q = normalizeQuality(quality);
  const level = q === 'good' ? 4 : q === 'fair' ? 3 : q === 'poor' ? 1 : 0;
  const label = q === 'good' ? 'Good connection' : q === 'fair' ? 'Fair connection' : q === 'poor' ? 'Weak connection' : 'Measuring connection';
  return (
    <span className={`hl-signal hl-signal--${level}`} role="img" aria-label={label} title={label}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={i <= level ? 'mm-mobile-pip__signal-bar mm-mobile-pip__signal-bar--on' : 'mm-mobile-pip__signal-bar'} />
      ))}
    </span>
  );
}

function VideoTile({
  stream, isMe, isEmpty, isSearching, isActiveSpeaker = false, quality = 'good', handRaised = false,
  deskStyle = false, isMuted = false, hideTileMic = false, country = '', label = '',
  cameraOff = false, screenSharing = false, reconnecting = false, isHost = false, emptyAction = null, emptyHint = '',
}) {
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
    return attachStreamToVideo(el, stream);
  }, [stream, streamTick]);

  if (isSearching) {
    return (
      <div className="video-tile hl-gtile hl-gtile--empty">
        <VideoLogoPlaceholder label="Entering room…" compact />
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className={`video-tile hl-gtile hl-gtile--empty min-h-0 min-w-0 overflow-hidden ${deskStyle ? 'mm-group-desk-tile' : ''}`}>
        <div className="hl-gtile__empty">
          <span className="hl-gtile__empty-icon" aria-hidden><MmIcon name="userPlus" size={22} /></span>
          <p>Open seat</p>
          {emptyHint && <span className="hl-gtile__empty-hint">{emptyHint}</span>}
          {emptyAction}
        </div>
      </div>
    );
  }

  const tileLabel = label || (isMe ? 'You' : 'Guest');
  // Where this person is, on the tile itself — in a pod of four "which one is
  // the guest from Brazil" is otherwise unanswerable.
  const place = country ? countryName(country) : '';
  const initial = (isMe ? 'Y' : (place || tileLabel).charAt(0) || 'G').toUpperCase();

  return (
    <div
      className={`video-tile hl-gtile relative min-h-0 min-w-0 overflow-hidden ${deskStyle ? 'mm-group-desk-tile' : ''} ${isMe && !screenSharing ? 'mirror' : ''} ${isActiveSpeaker ? 'hl-gtile--speaking mm-group-desk-tile--speaking' : ''}`}
      aria-label={`${tileLabel}${place ? `, ${place}` : ''}${isMuted ? ', muted' : ''}${cameraOff ? ', camera off' : ''}${isActiveSpeaker ? ', speaking' : ''}`}
    >
      {stream ? (
        <video ref={ref} autoPlay playsInline muted={isMe} className={`absolute inset-0 w-full h-full bg-black ${screenSharing ? 'object-contain' : 'object-cover'} ${cameraOff ? 'opacity-0' : ''}`} />
      ) : (
        <VideoLogoPlaceholder label={isMe ? 'Camera starting…' : 'Connecting…'} compact />
      )}
      {stream && !streamLive && !cameraOff && (
        <div className="hl-gtile__state" role="status">
          <span>{isMe ? 'Camera starting…' : 'Connecting…'}</span>
        </div>
      )}
      {cameraOff && (
        <div className="hl-gtile__camoff">
          <span className="hl-gtile__avatar" aria-hidden>{initial}</span>
          <span className="hl-gtile__camoff-label"><MmIcon name="cameraOff" size={14} /> Camera off</span>
        </div>
      )}
      {reconnecting && (
        <div className="hl-gtile__state hl-gtile__state--warn" role="status">
          <span className="hl-dot hl-dot--search" aria-hidden /> Reconnecting…
        </div>
      )}

      <VideoWatermark />

      {handRaised && (
        <div className="hl-gtile__hand" aria-label="Hand raised">✋</div>
      )}

      <div className="hl-gtile__top">
        {screenSharing && <span className="hl-pill hl-pill--accent hl-gtile__badge"><MmIcon name="screenShare" size={13} /> Presenting</span>}
        {isActiveSpeaker && <span className="hl-pill hl-pill--live hl-gtile__badge">Speaking</span>}
        {!isMe && <TileSignal quality={quality} />}
      </div>

      <div className="hl-gtile__tag mm-group-desk-tile__tag">
        {!isMe && country && <CountryFlag country={country} size={13} title={place} />}
        <span className="truncate">{tileLabel}</span>
        {isHost && <span className="hl-gtile__host">Host</span>}
        {!hideTileMic && (
          <span className={`hl-gtile__mic${isMuted ? ' is-off' : ''}`} title={isMuted ? 'Muted' : 'Mic on'}>
            <MmIcon name={isMuted ? 'micOff' : 'mic'} size={13} />
          </span>
        )}
      </div>
    </div>
  );
}

const EMOJIS_3D = [
  { char: '🔥', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.webp' },
  { char: '💎', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f48e/512.webp' },
  { char: '🚀', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.webp' },
  { char: '✨', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.webp' },
  { char: '🎉', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f389/512.webp' },
  { char: '❤️', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2764_fe0f/512.webp' },
  { char: '😂', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f602/512.webp' },
  { char: '👑', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.webp' },
];

export default function GroupVideoRoom({ roomId: roomIdProp, interest: interestProp, nickname, isCreator = false, myCountry, socket, isQueuing, onLeave, onFindNewPod, onJoined, coinState, adsEnabled = false, adScripts = {}, registered = false, currentActiveSeconds = 0, conversationMode = 'free', topicContract = 'chill', calmMode: calmModeProp = false, isPro = false }) {
  const { balance = 0, streak = 0, canClaim = false, nextClaim = 0, claimCoins = () => { } } = coinState || {};
  const { iceServers } = useIceServers();
  const roomIdRef = useRef(null);
  const roomId = roomIdProp ?? roomIdRef.current;
  const [displayInterest, setDisplayInterest] = useState(interestProp || 'general');
  const videoPricing = useVideoPricing();
  const [isHost, setIsHost] = useState(false);
  const [roomMeta, setRoomMeta] = useState({ maxSize: 4, isPrivate: false, branded: false, roomTitle: null, creatorHost: null, entryFee: 0 });
  const [needCoins, setNeedCoins] = useState(null);
  const [peers, setPeers] = useState([]);
  const [participantCount, setParticipantCount] = useState(1);
  const [messages, setMessages] = useState([]);
  /* Set when the server pauses matching for this device after reports. */
  const [suspension, setSuspension] = useState(null);
  const [sparks, setSparks] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [showChat, setShowChat] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [isTranslatorActive, setIsTranslatorActive] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameInput, setRenameInput] = useState(displayInterest);
  const [icebreaker] = useState(() => ICEBREAKERS[Math.floor(Math.random() * ICEBREAKERS.length)]);
  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const [rawLocalStream, setRawLocalStream] = useState(null);
  const [localStreamReady, setLocalStreamReady] = useState(false);
  const peerConnectionsRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const pendingPeersRef = useRef([]);
  const pendingOffersRef = useRef([]);
  const peerNicksRef = useRef(new Map());
  const announcedPeersRef = useRef(new Set());
  const peerCountriesRef = useRef(new Map());
  const peerCreatorsRef = useRef(new Map());
  const hasJoinedRef = useRef(false);
  const hasAutoLeftRef = useRef(false);

  const getMonitorRoomId = useCallback(() => roomIdRef.current || roomIdProp, [roomIdProp]);

  useAdminMonitorFrames(socket, {
    active: !isQueuing,
    getRoomId: getMonitorRoomId,
    mode: 'group_video',
    localVideoRef,
  });
  const chatEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showGameModal, setShowGameModal] = useState(false);
  const [active3dEmoji, setActive3dEmoji] = useState(null);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [showLiveModal, setShowLiveModal] = useState(false);
  const [creatorLiveActive, setCreatorLiveActive] = useState(false);
  const recorderRef = useRef(null);
  const gridCaptureRef = useRef(null);
  const isRecordingRef = useRef(false);
  const chunksRef = useRef([]);
  const [chatNotice, setChatNotice] = useState(null);
  const [chatNoticeKey, setChatNoticeKey] = useState(0);
  const [faceBlur, setFaceBlur] = useState(() => {
    try { return localStorage.getItem('mm_face_blur') === '1'; } catch { return false; }
  });
  const [connectedSecs, setConnectedSecs] = useState(0);
  const [showWave, setShowWave] = useState(false);
  const [moodEmoji, setMoodEmoji] = useState(null);
  const [p2pHealth, setP2pHealth] = useState('good');
  const [strangerTyping, setStrangerTyping] = useState(false);
  const [goodVibesSent, setGoodVibesSent] = useState(false);
  const [goodVibesMatch, setGoodVibesMatch] = useState(false);
  const [viewMode, setViewMode] = useState('grid'); // 'grid' or 'speaker'
  const [activeSpeakerId, setActiveSpeakerId] = useState(null);
  const [pipPos, setPipPos] = useState('br');
  const [pipSize, setPipSize] = useState('md');
  const [pipHidden, setPipHidden] = useState(false);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 640 : false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showDevicePicker, setShowDevicePicker] = useState(false);
  const [showTipModal, setShowTipModal] = useState(false);
  const [showGiftDrawer, setShowGiftDrawer] = useState(false);
  const [tipTargetSid, setTipTargetSid] = useState(null);
  const [showProfileHandle, setShowProfileHandle] = useState(null);
  const [showRating, setShowRating] = useState(false);
  const [ratingDone, setRatingDone] = useState(false);
  const [chatCollapsed, setChatCollapsed] = useState(true);
  const [chatUnread, setChatUnread] = useState(0);
  const [peerRecording, setPeerRecording] = useState(false);
  const [videoDevices, setVideoDevices] = useState([]);
  const [audioDevices, setAudioDevices] = useState([]);
  const chatPanelRef = useRef(null);
  const [showParticipants, setShowParticipants] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [remoteRaisedHands, setRemoteRaisedHands] = useState(new Set()); // socketIds
  const [localReactions, setLocalReactions] = useState([]); // {id, emoji, x, y}
  const audioAnalyzersRef = useRef(new Map()); // socketId -> analyzer
  const typingTimerRef = useRef(null);
  const myTypingRef = useRef({ last: 0, timer: null });
  // Tell the room we are typing (the server already relays `typing` to
  // members as `stranger-typing`); throttled, with an idle stop after 2s.
  const emitGroupTyping = () => {
    const rid = roomIdRef.current || roomId;
    if (!socket || !rid) return;
    const t = myTypingRef.current;
    const now = Date.now();
    if (now - t.last > 1500) { t.last = now; socket.emit('typing', { roomId: rid, isTyping: true }); }
    clearTimeout(t.timer);
    t.timer = setTimeout(() => { t.last = 0; socket.emit('typing', { roomId: rid, isTyping: false }); }, 2000);
  };
  useEffect(() => () => clearTimeout(myTypingRef.current.timer), []);
  const chatNoticeTimerRef = useRef(null);
  const inputRef = useRef(null);
  const connTimerRef = useRef(null);
  const [calmMode, setCalmMode] = useState(calmModeProp);
  const [sfuEnabled, setSfuEnabled] = useState(false);
  const [sfuRoomId, setSfuRoomId] = useState(null);
  // v2 call chrome
  const [peerMedia, setPeerMedia] = useState(() => new Map()); // socketId -> { muted, cameraOff, screenSharing }
  const [callToasts, setCallToasts] = useState([]);
  const [sideTab, setSideTab] = useState('chat');
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [roomNotice, setRoomNotice] = useState(null); // { kind: 'full' | 'ended', message }
  const [infoSheet, setInfoSheet] = useState(null);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [joinedRoom, setJoinedRoom] = useState(false);
  const callRootRef = useRef(null);
  const screenTrackRef = useRef(null);
  const pushCallToast = useCallback((text, tone = 'info') => {
    if (!text) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setCallToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    setTimeout(() => setCallToasts((prev) => prev.filter((t) => t.id !== id)), 3600);
  }, []);
  const sfuEnabledRef = useRef(false);
  useEffect(() => { sfuEnabledRef.current = sfuEnabled; }, [sfuEnabled]);

  const showChatNotice = useCallback((text, duration = 4000) => {
    if (!text) return;
    setChatNotice(text);
    setChatNoticeKey((k) => k + 1);
    clearTimeout(chatNoticeTimerRef.current);
    chatNoticeTimerRef.current = setTimeout(() => setChatNotice(null), duration);
  }, []);

  const livekit = useLiveKitGroup({
    enabled: sfuEnabled,
    socket,
    roomId: sfuRoomId,
    nickname,
    active: !isQueuing && sfuEnabled && !!sfuRoomId,
  });

  useEffect(() => {
    if (sfuEnabled && livekit.localStream) {
      setRawLocalStream(livekit.localStream);
      localStreamRef.current = livekit.localStream;
      setLocalStreamReady(true);
    }
  }, [sfuEnabled, livekit.localStream]);

  const cameraSource = sfuEnabled ? livekit.localStream : rawLocalStream;
  const {
    publishStream: faceBlurStream,
    loading: faceBlurLoading,
  } = useFaceBlurStream(cameraSource, {
    enabled: faceBlur,
    mirror: facingMode === 'user',
  });
  const outboundStream = faceBlurStream || cameraSource;

  // SFU path: bind LiveKit local + remote tracks into existing UI state
  useEffect(() => {
    if (!sfuEnabled) return;
    if (outboundStream) {
      localStreamRef.current = outboundStream;
      setLocalStreamReady(true);
      if (localVideoRef.current) attachStreamToVideo(localVideoRef.current, outboundStream);
    }
  }, [sfuEnabled, outboundStream]);

  useEffect(() => {
    if (!sfuEnabled || !livekit.connected || isScreenSharing) return;
    const vt = faceBlur ? outboundStream?.getVideoTracks()?.[0] : cameraSource?.getVideoTracks()?.[0];
    if (!vt) return;
    void livekit.replacePublishedVideo(vt).catch(() => showChatNotice('Could not update camera. Try toggling the camera.'));
  }, [sfuEnabled, livekit.connected, faceBlur, outboundStream, cameraSource, isScreenSharing, livekit.replacePublishedVideo]);

  useEffect(() => {
    if (!sfuEnabled) return;
    setPeers((prev) => {
      const prevById = new Map(prev.map((p) => [p.socketId, p]));
      return livekit.remotes.map((r) => {
        const old = prevById.get(r.socketId);
        const incomingTracks = r.stream?.getTracks?.()?.length || 0;
        return {
          socketId: r.socketId,
          stream: incomingTracks ? r.stream : (old?.stream || r.stream || null),
          nickname: 'Anonymous',
          country: '',
          isCreator: false,
          muted: !!r.muted,
          cameraOff: !!r.cameraOff,
          screenSharing: !!r.screenSharing,
          quality: r.quality,
        };
      });
    });
    setParticipantCount(1 + livekit.remotes.length);
  }, [sfuEnabled, livekit.remotes]);

  useEffect(() => {
    if (sfuEnabled && livekit.connected) {
      setP2pHealth('good');
      showChatNotice('📡 Connected via LiveKit SFU');
    }
  }, [sfuEnabled, livekit.connected]);

  useEffect(() => {
    if (!sfuEnabled || !livekit.error) return;
    const rid = roomIdRef.current;
    if (socket && rid) socket.emit('sfu-fallback', { roomId: rid });
    if (!sfuEnabledRef.current) return;
    sfuEnabledRef.current = false;
    setSfuEnabled(false);
    setSfuRoomId(null);
    void livekitDisconnectRef.current?.();
    showChatNotice('Peer video enabled — connecting cameras…');
    requestMediaAccessRef.current?.();
  }, [sfuEnabled, livekit.error, socket, showChatNotice]);

  const unique = useUniqueSession({
    socket,
    roomId,
    status: isQueuing ? 'searching' : 'connected',
    messages,
    interest: displayInterest,
    conversationMode,
    topicContract,
    calmMode,
    autoConsent: true,
  });

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    setShowChat(true);
    // The side panel opens by default only where it sits beside the grid;
    // on phones and tablets it would cover the people you came to see.
    setChatCollapsed(typeof window !== "undefined" && window.innerWidth < 1024);
  }, [isMobile]);

  useChatSwipeCollapse(chatPanelRef, () => isMobile && setChatCollapsed(true));

  useEffect(() => {
    if (!chatCollapsed) setChatUnread(0);
  }, [showChat, chatCollapsed]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then((devices) => {
      setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
      setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
    }).catch(() => {});
  }, [localStreamReady]);

  const cyclePipCorner = () => {
    const pos = ['tr', 'tl', 'bl', 'br'];
    setPipPos(pos[(pos.indexOf(pipPos) + 1) % pos.length]);
  };

  const cyclePipSize = () => setPipSize((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'));

  const emitRecordingStatus = (recording) => {
    const rid = roomIdRef.current || roomId;
    if (socket && rid) socket.emit('peer-recording-status', { roomId: rid, recording });
  };

  const sendTip = (amount, targetSid) => {
    const rid = roomIdRef.current || roomId;
    const target = targetSid || tipTargetSid || peers.find((p) => p.isCreator)?.socketId;
    if (!socket || !rid || !target || balance < amount) return;
    socket.emit('tip-creator', { roomId: rid, targetSocketId: target, amount });
    showChatNotice(`Sent ${formatNuts(amount)} Nuts!`);
    setTipTargetSid(null);
  };

  const toggleGroupChat = () => {
    if (!chatCollapsed) {
      setChatCollapsed(true);
      return;
    }
    setChatCollapsed(false);
    setShowChat(true);
    setChatUnread(0);
    requestAnimationFrame(() => {
      chatPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleRateConversation = (rating) => {
    const rid = roomIdRef.current || roomId;
    socket?.emit('rate-conversation', { rating, roomId: rid });
    setRatingDone(true);
    setShowRating(false);
    showChatNotice('Thanks for your feedback!');
    finishLeaveRoom();
  };

  useEffect(() => {
    if (socket && !hasJoinedRef.current) {
      if (roomIdProp) {
        socket.emit('join-specific-group', { roomId: roomIdProp, nickname: nickname || 'Admin' });
      } else {
        socket.emit('join-group-by-topics', {
          interest: interestProp || 'general',
          nickname: 'Anonymous',
          mode: 'group_video',
        });
      }
      // Auto-join logic — NO WAITING SCREEN
    }
  }, [socket, roomIdProp, interestProp]);
  const [showReactionTooltip, setShowReactionTooltip] = useState(() => !localStorage.getItem('mm_grp_seen_reaction_tooltip'));
  const [localInterest, setLocalInterest] = useState(interestProp || 'general');
  const [joinRoomIdInput, setJoinRoomIdInput] = useState('');
  const [activeInterests, setActiveInterests] = useState([]);
  const [queuePos, setQueuePos] = useState(null);
  const [mediaError, setMediaError] = useState(null); // { type: 'denied'|'notfound'|'other', message }
  const [reconnectingPeers, setReconnectingPeers] = useState(new Set()); // socketIds with failed/disconnected ICE
  const [connectionQuality, setConnectionQuality] = useState(new Map()); // socketId -> 'good'|'fair'|'poor'
  const [pinnedId, setPinnedId] = useState(null); // 'local' or peer socketId for PiP
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportTargetSid, setReportTargetSid] = useState('');
  const firstGroupSocketConnectRef = useRef(true);

  const clearGroupRejoinStorage = () => {
    try {
      sessionStorage.removeItem('mm_group_rejoin_room');
      sessionStorage.removeItem('mm_group_rejoin_nick');
    } catch { /* ignore */ }
  };

  const stopGridCapture = useCallback(() => {
    isRecordingRef.current = false;
    if (recorderRef.current) {
      try { recorderRef.current.stop(); } catch { /* ignore */ }
      recorderRef.current = null;
    }
    gridCaptureRef.current?.stop();
    gridCaptureRef.current = null;
  }, []);

  const getGridStreams = useCallback(() => {
    const ordered = [localStreamRef.current, ...peers.slice(0, 3).map((p) => p.stream)];
    while (ordered.length < 4) ordered.push(null);
    return ordered;
  }, [peers]);

  const youtubeLive = useYoutubeLive({
    socket,
    enabled: isCreator,
    roomId: roomIdRef.current || roomIdProp || roomId,
    onStop: () => {
      if (!isRecordingRef.current) {
        gridCaptureRef.current?.stop();
        gridCaptureRef.current = null;
      }
    },
  });

  const releaseLocalMedia = useCallback(() => {
    if (youtubeLive.isLive) youtubeLive.stopLive();
    stopGridCapture();
    setIsRecording(false);
    const wasSfu = sfuEnabledRef.current;
    if (wasSfu) {
      void livekit.disconnect();
      setSfuEnabled(false);
      sfuEnabledRef.current = false;
      setSfuRoomId(null);
    }
    if (localStreamRef.current) {
      if (!wasSfu) {
        releaseMediaStream(localStreamRef.current, localVideoRef.current);
      }
      localStreamRef.current = null;
    }
    setLocalStreamReady(false);
    peerConnectionsRef.current.forEach((pc) => {
      try { pc.close(); } catch { /* ignore */ }
    });
    peerConnectionsRef.current.clear();
  }, [stopGridCapture, youtubeLive, livekit]);

  const releaseLocalMediaRef = useRef(releaseLocalMedia);
  useEffect(() => { releaseLocalMediaRef.current = releaseLocalMedia; }, [releaseLocalMedia]);

  useEffect(() => () => {
    try {
      const s = window.socket;
      if (roomIdRef.current) s?.emit('leave-room', { roomId: roomIdRef.current });
      else s?.emit('cancel-group-queue');
    } catch { /* ignore */ }
    releaseLocalMediaRef.current?.();
  }, []);

  const finishLeaveRoom = useCallback(() => {
    const rid = roomIdRef.current;
    releaseLocalMedia();
    clearGroupRejoinStorage();
    try {
      const s = window.socket;
      if (rid) s?.emit('leave-room', { roomId: rid });
      else s?.emit('cancel-group-queue');
    } catch { /* ignore */ }
    roomIdRef.current = null;
    onLeave();
  }, [onLeave, releaseLocalMedia]);

  const handleLeaveRoom = useCallback(() => {
    const hadChat = messages.filter((m) => !m.system).length > 2;
    if (hadChat && !ratingDone) {
      setShowRating(true);
      return;
    }
    finishLeaveRoom();
  }, [messages, ratingDone, finishLeaveRoom]);

  // Refs so socket handlers always see latest values without re-registering listeners
  const handleLeaveRoomRef = useRef(handleLeaveRoom);
  const onJoinedRef = useRef(onJoined);
  const nicknameRef = useRef(nickname);
  useEffect(() => { handleLeaveRoomRef.current = handleLeaveRoom; }, [handleLeaveRoom]);
  useEffect(() => { onJoinedRef.current = onJoined; }, [onJoined]);
  useEffect(() => { nicknameRef.current = nickname; }, [nickname]);

  useEffect(() => {
    const remote = peers.find((p) => p.socketId !== socket?.id);
    if (remote?.socketId) setReportTargetSid(remote.socketId);
  }, [peers, socket?.id]);

  useEffect(() => {
    if (!socket) return;
    const onConnect = () => {
      if (firstGroupSocketConnectRef.current) {
        firstGroupSocketConnectRef.current = false;
        return;
      }
      const rid = roomIdRef.current || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mm_group_rejoin_room') : null);
      const nick = (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mm_group_rejoin_nick') : null) || nickname || 'Anonymous';
      if (rid) {
        socket.emit('join-specific-group', { roomId: rid, nickname: nick });
        showChatNotice('🔄 Rejoining your pod after reconnect…');
      }
    };
    socket.on('connect', onConnect);
    return () => socket.off('connect', onConnect);
  }, [socket, nickname]);

  const ensureGridCapture = () => {
    if (!gridCaptureRef.current) {
      gridCaptureRef.current = createGroupGridCapture({ width: 1280, height: 720, fps: 24 });
    }
    gridCaptureRef.current.start(getGridStreams());
    return gridCaptureRef.current;
  };

  const startRecording = () => {
    if (!isCreator) { showChatNotice('⚠️ Recording is for verified creators only.'); return; }
    if (!localStreamRef.current) { showChatNotice('⚠️ Start your camera first.'); return; }
    const mimeType = pickRecorderMimeType();
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      showChatNotice('⚠️ WebM recording not supported on this browser.');
      return;
    }
    const capture = ensureGridCapture();
    const combined = capture.getCombinedStream();
    chunksRef.current = [];
    isRecordingRef.current = true;
    const recorder = new MediaRecorder(combined, { mimeType, videoBitsPerSecond: 2_500_000 });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      isRecordingRef.current = false;
      const blob = new Blob(chunksRef.current, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Helloooo_GroupGrid_${Date.now()}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      if (!youtubeLive.isLive) stopGridCapture();
      setIsRecording(false);
      emitRecordingStatus(false);
    };
    recorder.start(1000);
    recorderRef.current = recorder;
    setIsRecording(true);
    emitRecordingStatus(true);
    showChatNotice('🎥 Recording 2×2 grid');
  };

  const stopRecording = () => {
    if (!recorderRef.current) return;
    recorderRef.current.stop();
    recorderRef.current = null;
    showChatNotice('🎥 Recording saved');
  };

  const startYoutubeLive = async (streamKey) => {
    if (!isCreator || !socket) return;
    if (!localStreamRef.current) {
      showChatNotice('⚠️ Start your camera first.');
      throw new Error('Start your camera first.');
    }
    const capture = ensureGridCapture();
    const combined = capture.getCombinedStream();
    try {
      await youtubeLive.startLive(streamKey, combined);
      setShowLiveModal(false);
      showChatNotice('🔴 Live on YouTube');
    } catch (err) {
      if (!isRecordingRef.current) {
        gridCaptureRef.current?.stop();
        gridCaptureRef.current = null;
      }
      showChatNotice(`⚠️ ${err.message || 'Could not go live'}`);
      throw err;
    }
  };

  const stopYoutubeLive = () => {
    youtubeLive.stopLive();
    showChatNotice('Live stream ended');
  };

  // Fetch active groups/interests on mount and when modal opens
  const fetchInterests = () => {
    fetch(`${API_BASE}/api/rooms/active-interests?mode=group_video`)
      .then(res => res.json())
      .then(data => setActiveInterests(data.interests || []))
      .catch(() => { });
  };

  useEffect(() => {
    fetchInterests();
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  /* Matching paused after reports — say so instead of leaving them queueing
     against a server that will refuse every join. */
  useEffect(() => {
    if (!socket) return undefined;
    const onSuspended = (d) => setSuspension({
      until: Date.now() + (Number(d?.secondsLeft) || 0) * 1000,
      strikes: Number(d?.strikes) || 0,
    });
    const onLifted = () => setSuspension(null);
    socket.on('match-suspended', onSuspended);
    socket.on('match-suspension-lifted', onLifted);
    return () => {
      socket.off('match-suspended', onSuspended);
      socket.off('match-suspension-lifted', onLifted);
    };
  }, [socket]);

  useEffect(() => {
    if (!suspension) return undefined;
    const ms = suspension.until - Date.now();
    if (ms <= 0) { setSuspension(null); return undefined; }
    const t = setTimeout(() => setSuspension(null), ms + 250);
    return () => clearTimeout(t);
  }, [suspension]);

  /* While the pod is still filling, the chat says so. It clears itself the
     moment somebody arrives, because the join handler drops every searching
     line when it writes the connected one. */
  useEffect(() => {
    if (!isQueuing) return;
    setMessages((prev) => (
      prev.some((x) => x.kind === 'match-searching')
        ? prev
        : [...prev.filter((x) => x.kind !== 'match-connected'), searchingMessage()]
    ));
  }, [isQueuing]);

  useEffect(() => {
    if (!isRecording && !youtubeLive.isLive) return;
    gridCaptureRef.current?.updateStreams(getGridStreams());
  }, [peers, isRecording, youtubeLive.isLive, getGridStreams, localStreamReady]);

  useEffect(() => {
    if (sessionStorage.getItem('mm_group_video_safety_seen')) return;
    showChatNotice('Stay safe — never share personal info. Report or leave anytime.', 6000);
    sessionStorage.setItem('mm_group_video_safety_seen', '1');
  }, [showChatNotice]);

  const peerRecordingNotified = useRef(false);
  useEffect(() => {
    if (peerRecording && !isCreator) {
      if (!peerRecordingNotified.current) {
        showChatNotice('A creator may be recording this session.', 5000);
        peerRecordingNotified.current = true;
      }
      return;
    }
    peerRecordingNotified.current = false;
  }, [peerRecording, isCreator, showChatNotice]);

  const creatorLiveNotified = useRef(false);
  useEffect(() => {
    if (creatorLiveActive && !isCreator) {
      if (!creatorLiveNotified.current) {
        showChatNotice('🔴 Creator is live on YouTube', 5000);
        creatorLiveNotified.current = true;
      }
      return;
    }
    creatorLiveNotified.current = false;
  }, [creatorLiveActive, isCreator, showChatNotice]);

  // Connection timer
  useEffect(() => {
    if (participantCount > 1) {
      if (!connTimerRef.current) {
        setConnectedSecs(0);
        connTimerRef.current = setInterval(() => setConnectedSecs(s => s + 1), 1000);
      }
    } else {
      clearInterval(connTimerRef.current);
      connTimerRef.current = null;
    }
    return () => clearInterval(connTimerRef.current);
  }, [participantCount]);

  const formatTimer = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const formatTimerLong = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  // Wave / Good Vibes listeners
  useEffect(() => {
    if (!socket) return;
    const onWave = () => { setShowWave(true); setTimeout(() => setShowWave(false), 2800); playWaveSound(); };
    const onGoodVibesMatch = () => { setGoodVibesMatch(true); showChatNotice('🤝 Group Synergy! Everyone felt the good vibes!'); playConnectSound(); };
    const onTyping = ({ isTyping, socketId }) => {
      if (socketId === socket.id) return;
      setStrangerTyping(isTyping);
      if (isTyping) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(() => setStrangerTyping(false), 3000);
      }
    };
    socket.on('wave-reaction', onWave);
    socket.on('good-vibes-match', onGoodVibesMatch);
    socket.on('stranger-typing', onTyping);
    return () => {
      socket.off('wave-reaction', onWave);
      socket.off('good-vibes-match', onGoodVibesMatch);
      socket.off('stranger-typing', onTyping);
    };
  }, [socket]);

  const sendWave = () => {
    if (socket && roomId) {
      socket.emit('send-wave', { roomId });
      setShowWave(true);
      setTimeout(() => setShowWave(false), 2800);
    }
  };

  const sendGoodVibes = () => {
    if (socket && roomId) {
      socket.emit('send-good-vibes', { roomId });
      setGoodVibesSent(true);
      showChatNotice('🤝 Good Vibes sent to the room!');
    }
  };

  // Mood analyzer
  useEffect(() => {
    const last = messages.filter(m => !m.system && m.socketId !== socket?.id).slice(-1)[0];
    if (!last?.text) return;
    const t = last.text.toLowerCase();
    if (/lol|haha|😂|😄|funny|lmao/.test(t)) setMoodEmoji('😂');
    else if (/wow|amazing|omg|whoa|really/.test(t)) setMoodEmoji('😮');
    else if (/hmm|think|maybe|wonder|idk/.test(t)) setMoodEmoji('🤔');
    else if (/great|nice|good|cool|love|awesome/.test(t)) setMoodEmoji('😊');
    else setMoodEmoji(null);
  }, [messages, socket]);

  // Process pending peers/offers once local stream is ready (mesh only)
  useEffect(() => {
    if (sfuEnabledRef.current) return;
    if (!localStreamReady || !socket) return;
    const pend = pendingPeersRef.current.splice(0);
    pend.forEach((sid) => doOffer(sid));
    const offs = pendingOffersRef.current.splice(0);
    offs.forEach(({ from, signal }) => doAnswer(from, signal));
  }, [localStreamReady, socket]);

  // Camera + Mic setup – mesh only (LiveKit publishes its own tracks)
  const requestMediaAccess = useCallback(async () => {
    if (sfuEnabledRef.current) return;
    if (localStreamRef.current) return;
    setMediaError(null);
    try {
      const constraints = {
        video: { facingMode: { ideal: facingMode }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        audio: { echoCancellation: true, noiseSuppression: true }
      };
      let s = null;
      try {
        s = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (e) {
        // Fallback for strict mobile devices
        s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: true
        });
      }
      localStreamRef.current = s;
      setRawLocalStream(s);
      setLocalStreamReady(true);
      setMediaError(null);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = s;
        localVideoRef.current.play().catch(() => { });
      }
    } catch (err) {
      mmDebug('grp.getUserMedia', err);
      const name = err?.name || '';
      const msg = err?.message || String(err);
      if (name === 'NotAllowedError' || msg.includes('Permission denied')) {
        setMediaError({ type: 'denied', message: 'Camera and microphone access was denied. Please ensure you have granted permissions in your browser/system settings.' });
      } else if (name === 'NotFoundError' || msg.includes('not found')) {
        setMediaError({ type: 'notfound', message: 'No camera or microphone found.' });
      } else {
        setMediaError({ type: 'other', message: msg || 'Could not access camera or microphone.' });
      }
      setLocalStreamReady(true);
    }
  }, [facingMode]);

  const requestMediaAccessRef = useRef(requestMediaAccess);
  useEffect(() => { requestMediaAccessRef.current = requestMediaAccess; }, [requestMediaAccess]);
  const livekitDisconnectRef = useRef(livekit.disconnect);
  useEffect(() => { livekitDisconnectRef.current = livekit.disconnect; }, [livekit.disconnect]);

  // Media released on true unmount via releaseLocalMediaRef above.

  // Sync local stream to video element when ref mounts (handles race)
  useEffect(() => {
    if (localStreamReady && outboundStream && localVideoRef.current) {
      localVideoRef.current.srcObject = outboundStream;
    }
  }, [localStreamReady, outboundStream, facingMode]);

  // Apply tracks to all active peer connections when outbound stream changes
  useEffect(() => {
    const s = outboundStream;
    if (!s || sfuEnabledRef.current) return;
    const vt = s.getVideoTracks()[0];
    const at = s.getAudioTracks()[0];

    peerConnectionsRef.current.forEach((pc) => {
      if (pc.signalingState === 'closed') return;
      const senders = pc.getSenders();
      const vs = senders.find((snd) => snd.track?.kind === 'video');
      const as = senders.find((snd) => snd.track?.kind === 'audio');

      if (vs && vt) vs.replaceTrack(vt).catch(() => { });
      if (as && at) as.replaceTrack(at).catch(() => { });
    });
  }, [outboundStream, localStreamReady, facingMode]);

  // Setup local audio analyzer for speaking detection
  useEffect(() => {
    if (localStreamReady && localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
      setupAudioAnalyzer('local', localStreamRef.current);
    }
    return () => { cleanupAudioAnalyzer('local'); };
  }, [localStreamReady, localStreamRef.current]);

  const toggleMute = () => {
    const next = !muted;
    if (sfuEnabledRef.current) {
      livekit.setMicEnabled(!next);
      setMuted(next);
      return;
    }
    if (!localStreamRef.current) return;
    localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    if (sfuEnabledRef.current) {
      livekit.setCameraEnabled(!next);
      setCameraOff(next);
      return;
    }
    if (!localStreamRef.current) return;
    localStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = !next));
    setCameraOff(next);
  };

  const setupAudioAnalyzer = (id, stream) => {
    try {
      if (audioAnalyzersRef.current.has(id)) cleanupAudioAnalyzer(id);
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyzer = ctx.createAnalyser();
      analyzer.fftSize = 256;
      source.connect(analyzer);
      audioAnalyzersRef.current.set(id, { analyzer, ctx });
    } catch (e) { }
  };

  const cleanupAudioAnalyzer = (id) => {
    const data = audioAnalyzersRef.current.get(id);
    if (data && data.ctx) {
      try { data.ctx.close(); } catch (e) { }
    }
    audioAnalyzersRef.current.delete(id);
  };

  useEffect(() => {
    const interval = setInterval(() => {
      let loudestId = null;
      let maxVol = 0;
      audioAnalyzersRef.current.forEach(({ analyzer }, id) => {
        const dataArr = new Uint8Array(analyzer.frequencyBinCount);
        analyzer.getByteFrequencyData(dataArr);
        const avg = dataArr.reduce((a, b) => a + b, 0) / dataArr.length;
        if (avg > maxVol && avg > 15) {
          maxVol = avg;
          loudestId = id;
        }
      });
      if (loudestId !== activeSpeakerId) setActiveSpeakerId(loudestId);
    }, 400);
    return () => clearInterval(interval);
  }, [activeSpeakerId, peers]);

  const createPeerConnection = (remoteId) => {
    if (peerConnectionsRef.current.has(remoteId)) return peerConnectionsRef.current.get(remoteId);
    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 4,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
      iceTransportPolicy: 'all',
    });

    const publish = outboundStream || localStreamRef.current;
    if (publish) {
      publish.getTracks().forEach((t) => pc.addTrack(t, publish));
    } else {
      // No local stream — recv-only so negotiation still completes
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (e) => {
      const rid = roomIdRef.current || roomId;
      if (!socket || !rid) return;
      socket.emit('webrtc-signal', {
        roomId: rid,
        targetSocketId: remoteId,
        type: 'ice-candidate',
        signal: e.candidate || null,
      });
    };

    pc.ontrack = (e) => {
      let stream = e.streams && e.streams[0];
      const track = e.track;
      if (!stream && track) stream = new MediaStream([track]);

      setPeers((prev) => {
        const existing = prev.find((p) => p.socketId === remoteId);
        const nick = peerNicksRef.current.get(remoteId) || 'Stranger';
        const ctry = peerCountriesRef.current.get(remoteId);
        const isCr = !!peerCreatorsRef.current.get(remoteId);
        const merged = mergeTrackIntoStream(existing?.stream, track) || stream;

        if (existing) {
          return prev.map((p) => (p.socketId === remoteId ? { ...p, stream: merged, nickname: nick, country: ctry, isCreator: isCr } : p));
        }
        return [...prev, { socketId: remoteId, stream: merged, nickname: nick, country: ctry, isCreator: isCr }];
      });

      if (e.track.kind === 'audio' && !audioAnalyzersRef.current.has(remoteId)) {
        const pcNow = peerConnectionsRef.current.get(remoteId);
        const recv = pcNow?.getReceivers?.().find((r) => r.track?.kind === 'audio');
        if (recv?.track) {
          const audioStream = new MediaStream([recv.track]);
          setupAudioAnalyzer(remoteId, audioStream);
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      mmDebug('grp-ice', remoteId, state);
      if (state === 'failed' || state === 'disconnected') {
        setP2pHealth('poor');
        setReconnectingPeers(prev => new Set(prev).add(remoteId));
        setTimeout(() => {
          if (pc.iceConnectionState === 'connected') {
            setReconnectingPeers(prev => { const n = new Set(prev); n.delete(remoteId); return n; });
            setP2pHealth('good');
          } else if (pc.iceConnectionState === 'failed') {
            setP2pHealth('failed');
            setPeers((p) => p.filter((x) => x.socketId !== remoteId));
            peerConnectionsRef.current.delete(remoteId);
            audioAnalyzersRef.current.delete(remoteId);
            setReconnectingPeers(prev => { const n = new Set(prev); n.delete(remoteId); return n; });
          }
        }, 5000);
      } else if (state === 'connected') {
        setP2pHealth('good');
        setReconnectingPeers(prev => { const n = new Set(prev); n.delete(remoteId); return n; });
      }
    };

    peerConnectionsRef.current.set(remoteId, pc);
    return pc;
  };

  const doOffer = async (remoteId) => {
    const rid = roomIdRef.current || roomId;
    if (!rid || !socket) return;
    const pc = createPeerConnection(remoteId);
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('webrtc-signal', { roomId: rid, targetSocketId: remoteId, type: 'offer', signal: offer });
    } catch (err) { mmDebug('grp.offer.err', err); }
  };

  const doAnswer = async (remoteId, offer) => {
    const rid = roomIdRef.current || roomId;
    if (!rid || !socket) return;
    const pc = createPeerConnection(remoteId);
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('webrtc-signal', { roomId: rid, targetSocketId: remoteId, type: 'answer', signal: answer });
    } catch (err) { mmDebug('grp.answer.err', err); }
  };

  const addIce = async (remoteId, candidate) => {
    const pc = peerConnectionsRef.current.get(remoteId);
    const pend = pendingCandidatesRef.current.get(remoteId) || [];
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
      } catch { return false; }
    };
    if (!(await add(candidate))) {
      pend.push(candidate);
      pendingCandidatesRef.current.set(remoteId, pend);
      return;
    }
    for (const c of pend) await add(c);
    pendingCandidatesRef.current.set(remoteId, []);
  };

  const retryAllIce = useCallback(async () => {
    const rid = roomIdRef.current || roomId;
    if (!rid || !socket) return;
    for (const [remoteId, pc] of peerConnectionsRef.current.entries()) {
      if (pc.signalingState === 'closed') continue;
      try {
        if (typeof pc.restartIce === 'function') pc.restartIce();
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        socket.emit('webrtc-signal', { roomId: rid, targetSocketId: remoteId, type: 'offer', signal: pc.localDescription });
      } catch (e) {
        mmDebug('grp-ice-restart.err', remoteId, e);
      }
    }
    showChatNotice('Reconnecting group video links…');
  }, [roomId, socket]);

  /* No shared-interest chip here on purpose: a pod is keyed by its topic, so
     everyone in it joined the SAME interest. A per-tile "you both like X" would
     print the same word on every tile and tell nobody anything. The country
     flag below does carry information, so that stays. */

  /* Same handover problem as 1:1, multiplied by the number of peers in the
     pod — every one of those links dies on the address change. */
  useNetworkRecovery(retryAllIce, !isQueuing && peers.length > 0);

  const sendMessage = (overrideText) => {
    // onClick passes a SyntheticEvent — only treat real strings as override text
    const raw = typeof overrideText === 'string' ? overrideText : chatInput;
    const t = String(raw || '').trim();
    const rid = roomIdRef.current || roomId;
    if (!t || !socket || !rid) {
      if (t && socket && !rid) showChatNotice('Still joining room… try again in a moment');
      return;
    }
    const payload = { roomId: rid, text: t };
    if (replyingTo) payload.replyTo = { id: replyingTo.id, text: replyingTo.text, nickname: replyingTo.nickname || 'Stranger' };
    socket.emit('send-message', payload);
    setChatInput('');
    setReplyingTo(null);
  };

  const generateAiSpark = async () => {
    if (isAiGenerating) return;
    setIsAiGenerating(true);
    try {
      const res = await fetch(`${API_BASE}/api/ai/spark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interest: displayInterest })
      });
      if (res.ok) {
        const data = await res.json();
        setChatInput(data.spark || '');
      } else {
        setChatInput(ICEBREAKERS[Math.floor(Math.random() * ICEBREAKERS.length)] || '');
      }
    } catch {
      setChatInput(ICEBREAKERS[Math.floor(Math.random() * ICEBREAKERS.length)] || '');
    } finally {
      setIsAiGenerating(false);
    }
  };

  useEffect(() => {
    if (!socket) return;

    const onGroupJoined = (data) => {
      const rid = data.roomId || roomIdRef.current;
      if (rid) roomIdRef.current = rid;
      if (rid) {
        try {
          sessionStorage.setItem('mm_group_rejoin_room', rid);
          sessionStorage.setItem('mm_group_rejoin_nick', nicknameRef.current || 'Anonymous');
        } catch { /* ignore */ }
      }
      if (data.interest) setDisplayInterest(data.interest);
      setJoinedRoom(true);
      setQueuePos(null);
      setIsHost((data.participantCount || 1) === 1);
      setRoomMeta((prev) => ({
        ...prev,
        maxSize: data.maxSize || prev.maxSize,
        isPrivate: !!data.isPrivate,
        branded: !!data.branded,
        roomTitle: data.roomTitle || prev.roomTitle,
        creatorHost: data.creatorHost || prev.creatorHost,
        entryFee: data.entryFee || 0,
      }));
      if (!hasJoinedRef.current) {
        hasJoinedRef.current = true;
        onJoinedRef.current?.(rid);
        void ensureNotifyPermission();
        notifyIfBackground('Group video', 'You are connected to a Helloooo group room 👋.');
      }
      setParticipantCount(data.participantCount ?? 1);
      if (data.sfu?.enabled) {
        setSfuEnabled(true);
        sfuEnabledRef.current = true;
        if (rid) setSfuRoomId(rid);
      } else {
        setSfuEnabled(false);
        sfuEnabledRef.current = false;
        setSfuRoomId(null);
        requestMediaAccessRef.current?.();
      }
    };

    const onExistingPeers = (data) => {
      if (data.roomId) roomIdRef.current = data.roomId;
      setParticipantCount((data.peers?.length || 0) + 1);
      const peerList = data.peers || [];
      peerList.forEach((p) => {
        if (p.nickname) peerNicksRef.current.set(p.socketId, p.nickname);
        if (p.country) peerCountriesRef.current.set(p.socketId, p.country);
        if (p.isCreator) peerCreatorsRef.current.set(p.socketId, true);
      });
      // Add peers immediately (stream: null) so tile exists; ontrack / LiveKit will add stream
      setPeers((prev) => {
        const existingIds = new Set(prev.map((p) => p.socketId));
        const toAdd = peerList.filter((p) => !existingIds.has(p.socketId)).map((p) => ({
          socketId: p.socketId, stream: null, nickname: p.nickname || 'Anonymous', country: p.country, isCreator: !!p.isCreator
        }));
        return toAdd.length ? [...prev, ...toAdd] : prev;
      });
      if (sfuEnabledRef.current) return;
      if (localStreamRef.current) {
        peerList.forEach((p) => doOffer(p.socketId));
      } else {
        pendingPeersRef.current.push(...peerList.map((p) => p.socketId));
      }
    };

    const onHistory = (data) => {
      if (data.roomId === (roomIdRef.current || roomId)) setMessages(data.messages || []);
    };

    const onMsg = (data) => {
      if (data.roomId === (roomIdRef.current || roomId)) {
        setMessages((m) => [...m.slice(-100), data]);
        // Trigger spark
        const el = document.getElementById('group-video-chat-messages');
        if (el) {
          const rect = el.getBoundingClientRect();
          setSparks(prev => [...prev.slice(-20), { id: nextMsgId('spark'), x: rect.left + rect.width / 2, y: rect.bottom - 100 }]);
        }
        if (data.socketId !== socket.id) {
          playMessageSound();
          if (chatCollapsed) setChatUnread((n) => n + 1);
        }
      }
    };

    const onUserJoined = (data) => {
      setParticipantCount(data.participantCount ?? 2);
      if (data.nickname) peerNicksRef.current.set(data.socketId, data.nickname);
      if (data.country) peerCountriesRef.current.set(data.socketId, data.country);
      if (data.isCreator) peerCreatorsRef.current.set(data.socketId, true);
      // The server can repeat user-joined for the same socket (renegotiation,
      // LiveKit reconnects); announce each person once.
      const announced = announcedPeersRef.current;
      if (!data.socketId || !announced.has(data.socketId)) {
        if (data.socketId) announced.add(data.socketId);
        setMessages((prev) => [
          ...prev.filter((x) => x.kind !== 'match-searching'),
          connectedMessage(data.country, { group: true }),
        ]);
        pushCallToast(data.country ? `Someone from ${countryName(data.country)} joined` : 'Someone joined the room', 'join');
        playConnectSound();
      }

      setPeers((prev) => {
        const isKnown = prev.some((p) => p.socketId === data.socketId);
        if (isKnown) return prev;
        return [...prev, {
          socketId: data.socketId,
          stream: null,
          nickname: data.nickname || 'Anonymous',
          country: data.country,
          interests: Array.isArray(data.interests) ? data.interests : [],
          isCreator: !!data.isCreator,
        }];
      });

      // Joining peer runs offers to everyone in existing-peers; avoid duplicate offers here (mesh glare).
    };

    const onUserLeft = (data) => {
      const sid = data.socketId || data.userId;
      if (sid) {
        setPeers((p) => {
          const leavingPeer = p.find((x) => x.socketId === sid);
          if (!sfuEnabledRef.current && leavingPeer?.stream) {
            leavingPeer.stream.getTracks().forEach((t) => {
              try { t.stop(); t.enabled = false; } catch { /* ignore */ }
            });
          }
          return p.filter((x) => x.socketId !== sid);
        });

        setParticipantCount((c) => {
          const next = Math.max(1, data.participantCount ?? c - 1);
          if (next === 1 && !isQueuing && !hasAutoLeftRef.current) {
            hasAutoLeftRef.current = true;
            setTimeout(() => { if (roomIdRef.current) handleLeaveRoomRef.current?.(); }, 2000);
          }
          return next;
        });

        const pc = peerConnectionsRef.current.get(sid);
        if (pc) {
          try {
            pc.onicecandidate = null;
            pc.ontrack = null;
            pc.onconnectionstatechange = null;
            pc.oniceconnectionstatechange = null;
            pc.getReceivers?.().forEach((r) => {
              try { r.track?.stop(); } catch { /* ignore */ }
            });
            pc.close();
          } catch { /* ignore */ }
          peerConnectionsRef.current.delete(sid);
        }
        pendingCandidatesRef.current.delete(sid);
        // Read the country before the maps are cleared — the goodbye line needs it.
        const goneCountry = peerCountriesRef.current.get(sid);
        peerNicksRef.current.delete(sid);
        announcedPeersRef.current.delete(sid);
        peerCountriesRef.current.delete(sid);
        peerCreatorsRef.current.delete(sid);
        setReconnectingPeers((prev) => {
          const n = new Set(prev);
          n.delete(sid);
          return n;
        });
        setMessages((m) => [...m, leftMessage(goneCountry)]);
        setPeerMedia((prev) => { if (!prev.has(sid)) return prev; const n = new Map(prev); n.delete(sid); return n; });
        pushCallToast('Someone left the room', 'leave');
        playDisconnectSound();
        cleanupAudioAnalyzer(sid);
      }
    };

    const onSignal = (data) => {
      if (sfuEnabledRef.current) return; // media via LiveKit SFU
      const from = data.fromSocketId;
      if (!from || from === socket.id) return;
      if (data.fromNickname) peerNicksRef.current.set(from, data.fromNickname);
      if (data.fromCountry) peerCountriesRef.current.set(from, data.fromCountry);
      if (data.fromIsCreator !== undefined) {
        peerCreatorsRef.current.set(from, !!data.fromIsCreator);
        setPeers(prev => prev.map(p => p.socketId === from ? { ...p, isCreator: !!data.fromIsCreator } : p));
      }
      if (data.type === 'offer') {
        if (localStreamRef.current) {
          doAnswer(from, data.signal);
        } else {
          pendingOffersRef.current.push({ from, signal: data.signal });
        }
      } else if (data.type === 'answer') {
        const pc = peerConnectionsRef.current.get(from);
        if (pc) {
          if (pc.signalingState !== 'have-local-offer') return;
          try {
            pc.setRemoteDescription(new RTCSessionDescription(data.signal)).then(() => {
              const pend = pendingCandidatesRef.current.get(from) || [];
              pend.forEach((c) => {
                pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => { });
              });
              pendingCandidatesRef.current.set(from, []);
            });
          } catch (err) { mmDebug('grp.setRemoteDesc', err); }
        }
      } else if (data.type === 'ice-candidate') addIce(from, data.signal ?? null);
    };

    const onSystemMsg = (data) => setMessages((m) => [...m, { id: nextMsgId('sys'), system: true, text: `📢 ADMIN: ${data.message}`, ts: Date.now() }]);
    const onRoomEndedByAdmin = (data) => {
      setRoomNotice({ kind: 'ended', message: data?.message || 'This room was closed by a moderator.' });
      showChatNotice(data?.message || '⚠️ This session was terminated by administrative protocol.');
      setTimeout(() => handleLeaveRoomRef.current?.(), 2000);
    };

    const onSessionTerminatedByAdmin = (data) => {
      setRoomNotice({ kind: 'ended', message: data?.message || 'Your session was ended by a moderator.' });
      showChatNotice(data?.message || '⚠️ Your session was terminated by a moderator.');
      setTimeout(() => handleLeaveRoomRef.current?.(), 2500);
    };

    const onGroupRenamed = (data) => {
      setDisplayInterest(data.interest);
      showChatNotice(`🏷️ Room renamed to #${data.interest} by ${data.nickname}`);
    };

    socket.on('group-joined', onGroupJoined);
    socket.on('existing-peers', onExistingPeers);
    socket.on('chat-history', onHistory);
    socket.on('chat-message', onMsg);
    socket.on('user-joined', onUserJoined);
    socket.on('user-left', onUserLeft);
    socket.on('webrtc-signal', onSignal);
    socket.on('system-announcement', onSystemMsg);
    socket.on('room-ended-by-admin', onRoomEndedByAdmin);
    socket.on('session-terminated-by-admin', onSessionTerminatedByAdmin);
    socket.on('group-renamed', onGroupRenamed);
    const onRoomUpdated = (data) => {
      setRoomMeta((prev) => ({
        ...prev,
        maxSize: data.maxSize ?? prev.maxSize,
        isPrivate: data.isPrivate ?? prev.isPrivate,
        branded: data.branded ?? prev.branded,
        roomTitle: data.roomTitle ?? prev.roomTitle,
        creatorHost: data.creatorHost ?? prev.creatorHost,
        entryFee: data.entryFee ?? prev.entryFee,
      }));
      if (data.roomTitle) setDisplayInterest(data.roomTitle);
    };
    const onNeedCoins = (data) => setNeedCoins(data || { message: 'Not enough Nuts' });
    socket.on('group-video:updated', onRoomUpdated);
    socket.on('video:need-coins', onNeedCoins);
    const onSignalRateLimited = (data) => {
      const msg = data?.message || 'Too many WebRTC signals. Please wait.';
      showChatNotice(typeof msg === 'string' ? `⏱️ ${msg}` : '⏱️ Rate limited — wait a few seconds.');
    };
    socket.on('signal-rate-limited', onSignalRateLimited);

    const onSfuFallback = () => {
      if (!sfuEnabledRef.current) return;
      sfuEnabledRef.current = false;
      setSfuEnabled(false);
      setSfuRoomId(null);
      void livekitDisconnectRef.current?.();
      showChatNotice('Peer video enabled — connecting cameras…');
      requestMediaAccessRef.current?.();
    };
    socket.on('sfu-fallback', onSfuFallback);

    return () => {
      socket.off('group-joined', onGroupJoined);
      socket.off('existing-peers', onExistingPeers);
      socket.off('chat-history', onHistory);
      socket.off('chat-message', onMsg);
      socket.off('user-joined', onUserJoined);
      socket.off('user-left', onUserLeft);
      socket.off('webrtc-signal', onSignal);
      socket.off('system-announcement', onSystemMsg);
      socket.off('room-ended-by-admin', onRoomEndedByAdmin);
      socket.off('session-terminated-by-admin', onSessionTerminatedByAdmin);
      socket.off('group-renamed', onGroupRenamed);
    socket.off('group-video:updated', onRoomUpdated);
    socket.off('video:need-coins', onNeedCoins);
      socket.off('signal-rate-limited', onSignalRateLimited);
      socket.off('sfu-fallback', onSfuFallback);
    };
  // Handlers read latest values through refs — register once per socket
  }, [socket]);

  // Auxiliary listeners — registered once per socket; latest values via refs
  useEffect(() => {
    if (!socket) return;
    const on3dEmoji = (data) => {
      setActive3dEmoji(data);
      setTimeout(() => setActive3dEmoji(null), 3000);
    };
    const onMediaMessage = (data) => {
      setMessages(prev => [...prev.slice(-100), { ...data, media: true }]);
    };
    const onServerError = (data) => {
      showChatNotice(data?.message || 'Something went wrong.');
    };
    const onRoomFull = (data) => {
      setRoomNotice({ kind: 'full', message: data?.message || 'This room is full.' });
      showChatNotice(data?.message || 'This room is full. Try another hub or wait.');
      setTimeout(() => handleLeaveRoomRef.current?.(), 2500);
    };
    const onQueueWait = (data) => {
      setQueuePos(data.queuePosition);
    };
    const onHandRaise = ({ socketId, raised }) => {
      setRemoteRaisedHands(prev => {
        const next = new Set(prev);
        if (raised) next.add(socketId);
        else next.delete(socketId);
        return next;
      });
    };
    const onRoomReaction = ({ socketId, emoji }) => {
      const id = Math.random().toString(36).substr(2, 9);
      const reaction = { id, socketId, emoji, x: 20 + Math.random() * 60, y: 50 + Math.random() * 30 };
      setLocalReactions(prev => [...prev, reaction]);
      setTimeout(() => setLocalReactions(prev => prev.filter(r => r.id !== id)), 4000);
    };
    const onPeerRecording = ({ recording }) => setPeerRecording(!!recording);
    const onCreatorLive = ({ live }) => setCreatorLiveActive(!!live);
    const onTipReceived = ({ fromNickname, amount }) => showChatNotice(`💰 ${fromNickname} tipped you ${formatNuts(amount)} Nuts!`);
    socket.on('3d-emoji', on3dEmoji);
    socket.on('media-message', onMediaMessage);
    socket.on('error', onServerError);
    socket.on('room-full', onRoomFull);
    socket.on('waiting-in-group-queue', onQueueWait);
    socket.on('hand-raise', onHandRaise);
    const onGroupMediaState = ({ socketId: sid, muted: m, cameraOff: c, screenSharing: sh }) => {
      if (!sid) return;
      setPeerMedia((prev) => new Map(prev).set(sid, { muted: !!m, cameraOff: !!c, screenSharing: !!sh }));
    };
    socket.on('group-media-state', onGroupMediaState);
    socket.on('room-reaction', onRoomReaction);
    socket.on('peer-recording-status', onPeerRecording);
    socket.on('creator-live-status', onCreatorLive);
    socket.on('creator-tip-received', onTipReceived);
    return () => {
      socket.off('3d-emoji', on3dEmoji);
      socket.off('media-message', onMediaMessage);
      socket.off('hand-raise', onHandRaise);
      socket.off('group-media-state', onGroupMediaState);
      socket.off('room-reaction', onRoomReaction);
      socket.off('peer-recording-status', onPeerRecording);
      socket.off('creator-live-status', onCreatorLive);
      socket.off('creator-tip-received', onTipReceived);
      socket.off('error', onServerError);
      socket.off('room-full', onRoomFull);
      socket.off('waiting-in-group-queue', onQueueWait);
    };
  }, [socket]);

  const toggleHandRaise = () => {
    const next = !handRaised;
    setHandRaised(next);
    if (socket && (roomIdRef.current || roomId)) {
      socket.emit('hand-raise', { roomId: roomIdRef.current || roomId, raised: next });
    }
  };

  const sendReaction = (emoji) => {
    if (socket && (roomIdRef.current || roomId)) {
      socket.emit('room-reaction', { roomId: roomIdRef.current || roomId, emoji });
    }
  };

  const inviteUrl = () => {
    const rid = roomIdRef.current || roomId;
    return rid ? `${window.location.origin}/join/${encodeURIComponent(rid)}` : window.location.origin;
  };

  const copyRoomLink = async () => {
    const url = inviteUrl();
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch { /* ignore */ }
    }
    pushCallToast(ok ? 'Invite link copied — send it to up to 3 people' : `Copy this link: ${url}`, ok ? 'success' : 'info');
    if (ok) {
      setInviteCopied(true);
      setTimeout(() => setInviteCopied(false), 2200);
    }
  };

  const shareInviteLink = async () => {
    const url = inviteUrl();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join my Helloooo group video', text: 'Join my group video on Helloooo — up to 4 people.', url });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;
      }
    }
    copyRoomLink();
  };

  const toggleFullscreen = () => {
    const el = callRootRef.current;
    try {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else el?.requestFullscreen?.();
    } catch { /* unsupported */ }
  };

  const generateRandomRoom = () => {
    const randomId = Math.random().toString(36).substring(2, 10);
    setJoinRoomIdInput(randomId);
    showChatNotice('🎲 Random ID Generated!');
  };

  const send3dEmoji = (emoji) => {
    if (!isCreator) { showChatNotice('⚠️ Creator feature only'); return; }
    if (balance < 5) { showChatNotice('⚠️ Need 5 Nuts!'); return; }
    if (socket && (roomIdRef.current || roomId)) {
      // Server authoritatively charges coins on send-3d-emoji — no client spend-coins
      socket.emit('send-3d-emoji', { roomId: roomIdRef.current || roomId, emoji });
      setShowEmojiPicker(false);
    }
  };

  const handleMediaUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const type = file.type.startsWith('video') ? 'video' : 'image';
    const cost = type === 'video' ? 15 : 10;
    if (balance < cost) { showChatNotice(`⚠️ Need ${formatNuts(cost)} Nuts!`); e.target.value = ''; return; }

    if (type === 'video') {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = function () {
        window.URL.revokeObjectURL(video.src);
        if (video.duration > 6) {
          showChatNotice('⚠️ Video must be 5 seconds or less!');
          return;
        }
        processUpload(file);
      };
      video.src = URL.createObjectURL(file);
    } else {
      processUpload(file);
    }
    e.target.value = '';
  };

  const processUpload = (file) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      socket.emit('send-media', { roomId: roomIdRef.current || roomId, type: file.type.startsWith('video') ? 'video' : 'image', content: ev.target.result });
    };
    reader.readAsDataURL(file);
  };

  const restoreCameraTrack = () => {
    const restore = outboundStream?.getVideoTracks()?.[0] || rawLocalStream?.getVideoTracks()?.[0];
    if (restore) replaceOutgoingVideoTracks(peerConnectionsRef.current, restore);
  };

  const stopScreenShare = async () => {
    if (sfuEnabledRef.current) {
      try { await livekit.setScreenShareEnabled(false); } catch { /* ignore */ }
      setIsScreenSharing(false);
      return;
    }
    const t = screenTrackRef.current;
    screenTrackRef.current = null;
    try { t?.stop(); } catch { /* ignore */ }
    setIsScreenSharing(false);
    restoreCameraTrack();
  };

  const startScreenShare = async () => {
    if (isScreenSharing) { await stopScreenShare(); return; }
    if (!navigator.mediaDevices?.getDisplayMedia) { pushCallToast('Screen sharing is not supported on this device'); return; }
    if (balance < 50) { showChatNotice('⚠️ Need 50 Nuts for Screen Share!'); pushCallToast('Screen share needs 50 Nuts'); return; }
    if (sfuEnabledRef.current) {
      try {
        const sharing = await livekit.setScreenShareEnabled(true);
        if (sharing) {
          // Charge after the picker (cancelling it costs nothing); stop the
          // share again if the server says the coins aren't there.
          const paid = await spendCoins(socket, 'screenshare');
          if (!paid.ok) {
            try { await livekit.setScreenShareEnabled(false); } catch { /* ignore */ }
            setIsScreenSharing(false);
            pushCallToast(paid.error || 'Screen share needs 50 Nuts');
            return;
          }
          setIsScreenSharing(true);
          pushCallToast('You are sharing your screen', 'success');
        }
      } catch (e) {
        mmDebug('screenshare.sfu.err', e);
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = stream.getVideoTracks()[0];
      // Server price table charges 'screenshare' (50) — only share once paid.
      const paid = await spendCoins(socket, 'screenshare');
      if (!paid.ok) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
        pushCallToast(paid.error || 'Screen share needs 50 Nuts');
        return;
      }
      screenTrackRef.current = track;

      for (const pc of peerConnectionsRef.current.values()) {
        const sender = pc.getSenders().find((sd) => sd.track?.kind === 'video');
        if (sender) sender.replaceTrack(track);
      }

      setIsScreenSharing(true);
      pushCallToast('You are sharing your screen', 'success');
      track.onended = () => {
        screenTrackRef.current = null;
        setIsScreenSharing(false);
        restoreCameraTrack();
      };
    } catch (e) {
      mmDebug('screenshare.err', e);
    }
  };

  // Keep the button honest if the browser's own "Stop sharing" ends an SFU share.
  useEffect(() => {
    if (sfuEnabled && isScreenSharing && !livekit.screenSharing) setIsScreenSharing(false);
  }, [sfuEnabled, isScreenSharing, livekit.screenSharing]);

  // Tell the room about our mic / camera / screen state (re-sent when people join).
  useEffect(() => {
    const rid = roomIdRef.current || roomId;
    if (!socket || !rid || !joinedRoom) return;
    socket.emit('group-media-state', { roomId: rid, muted, cameraOff, screenSharing: isScreenSharing });
  }, [socket, roomId, joinedRoom, muted, cameraOff, isScreenSharing, participantCount]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // AI Translation Hook
  useEffect(() => {
    if (!isTranslatorActive) return;
    const untranslated = messages.filter(m => !m.system && !m.translated && m.nickname !== nickname && m.text && m.text.length > 3);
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

  // Connection quality monitoring via getStats
  useEffect(() => {
    const interval = setInterval(async () => {
      const next = new Map();
      for (const [sid, pc] of peerConnectionsRef.current) {
        try {
          const stats = await pc.getStats();
          let rtt = 999;
          for (const r of stats.values()) {
            if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.roundTripTime) {
              rtt = Math.min(rtt, r.roundTripTime * 1000);
            }
          }
          let q = 'good';
          if (rtt > 300) q = 'poor';
          else if (rtt > 150) q = 'fair';
          next.set(sid, q);
        } catch { next.set(sid, 'fair'); }
      }
      setConnectionQuality(prev => {
        const same = prev.size === next.size && [...prev].every(([k, v]) => next.get(k) === v);
        return same ? prev : next;
      });
    }, 3000);
    return () => clearInterval(interval);
  }, [peers]);

  useEffect(() => () => {
    peerConnectionsRef.current.forEach((pc) => pc.close());
    peerConnectionsRef.current.clear();
    audioAnalyzersRef.current.forEach(({ ctx }) => {
      try { ctx.close(); } catch (e) { }
    });
    audioAnalyzersRef.current.clear();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
    }
  }, []);

  // Keyboard shortcut - Escape to leave
  useEffect(() => {
    const handler = (e) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      setShowLeaveConfirm(true);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleLeaveRoom]);

  // Build adaptive tile array: [local, ...peers, ...empty/searching]
  const submitGroupReport = ({ reason, block }) => {
    const rid = roomIdRef.current || roomId;
    const target = reportTargetSid || peers.find((p) => p.socketId !== socket?.id)?.socketId;
    if (socket && rid) {
      socket.emit('report-user', {
        roomId: rid,
        reason: String(reason || 'unspecified'),
        ...(target ? { targetSocketId: target } : {}),
      });
      if (block && target) {
        socket.emit('block-user', { targetSocketId: target });
        showChatNotice('User blocked');
      }
    }
    mmDebug('group-report', reason, block);
  };

  const reportParticipantPicker = peers.filter((p) => p.socketId !== socket?.id).length > 0 ? (
    <div className="mb-5">
      <label className="block text-[10px] font-black uppercase tracking-widest text-white/35 mb-2">Participant</label>
      <select
        value={reportTargetSid}
        onChange={(e) => setReportTargetSid(e.target.value)}
        className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-rose-500/40"
      >
        {peers.filter((p) => p.socketId !== socket?.id).map((p) => (
          <option key={p.socketId} value={p.socketId} className="bg-[#111]">
            {p.nickname || p.socketId?.slice(0, 8) || 'User'}
          </option>
        ))}
      </select>
    </div>
  ) : null;

  const desktopLayout = !isMobile;
  const roomTitle = (displayInterest || 'general').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const connLevel = p2pHealth === 'failed' ? 1 : p2pHealth !== 'good' ? 2 : [...connectionQuality.values()].some((q) => q === 'poor') ? 2 : 4;
  const connLabel = connLevel >= 4 ? 'Good Connection' : connLevel >= 2 ? 'Fair Connection' : 'Poor Connection';

  return (
    <div className={`h-[100dvh] min-h-0 flex flex-col text-white overflow-hidden font-sans select-none selection:bg-violet-500/25 ${desktopLayout ? 'mm-group-desk-shell' : 'mm-group-mobile-shell'}`}>

      {/* 3D EMOJI OVERLAY */}
      {active3dEmoji && (
        <div className="fixed inset-0 z-[1000] pointer-events-none flex items-center justify-center bg-black/20 backdrop-blur-[2px]">
          <div className="animate-3d-emoji-pop flex flex-col items-center gap-6">
            <div className="relative">
              <div className="absolute inset-0 blur-3xl bg-white/20 rounded-full" />
              <img src={active3dEmoji.emoji.url} className="w-48 h-48 relative drop-shadow-[0_0_40px_rgba(255,255,255,0.4)]" alt="3d" />
            </div>
            <div className="px-6 py-2.5 rounded-2xl bg-black/80 border border-white/10 backdrop-blur-xl shadow-2xl">
              <span className="text-sm font-black uppercase tracking-[0.2em]">Someone sent {active3dEmoji.emoji.char}</span>
            </div>
          </div>
        </div>
      )}

      {/* Lazy camera start — mesh; SFU auto-connects via LiveKit */}
      {!localStreamReady && !mediaError && (
        <div className="absolute inset-0 z-[300] bg-[#120A20]/95 flex flex-col items-center justify-center p-6 text-center">
          {sfuEnabled ? (
            <>
              <h2 className="text-xl font-bold text-white mb-2">Connecting to LiveKit SFU…</h2>
              <p className="text-sm text-white/60 mb-6 max-w-sm">Group video media is relayed through the Selective Forwarding Unit — not peer-to-peer mesh.</p>
              <div className="w-10 h-10 border-2 border-violet-400/30 border-t-violet-400 rounded-full animate-spin" />
              {livekit.error && <p className="mt-4 text-xs text-rose-300">{livekit.error}</p>}
            </>
          ) : (
            <>
              <h2 className="text-xl font-bold text-white mb-2">Ready to join on video?</h2>
              <p className="text-sm text-white/60 mb-6 max-w-sm">Camera starts only when you tap below — saves battery and reduces device heat.</p>
              <button
                type="button"
                onClick={requestMediaAccess}
                className="hl-btn hl-btn--primary min-h-[52px] px-8 text-base"
              >
                Start camera & microphone
              </button>
            </>
          )}
          <button type="button" onClick={handleLeaveRoom} className="mt-4 text-xs text-white/50 hover:text-white underline min-h-[44px]">Leave room</button>
        </div>
      )}

      <MatchSuspendedNotice
        suspension={suspension}
        onAppeal={() => { try { window.open('mailto:support@helloooo.app?subject=Matching%20pause%20appeal', '_blank'); } catch { /* ignore */ } }}
        onBack={handleLeaveRoom}
      />

      {/* Media permission error overlay */}
      {mediaError && (
        <div className="absolute inset-0 z-[300] bg-[#120A20]/98 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-center animate-fade-in">
          <div className="w-20 h-20 rounded-full bg-rose-500/20 border-2 border-rose-500/40 flex items-center justify-center text-4xl mb-6">📷</div>
          <h2 className="text-xl font-bold text-white mb-2">Camera & Mic Access Needed</h2>
          <p className="text-sm text-white/70 mb-6 max-w-sm">{mediaError.message}</p>
          <button
            onClick={requestMediaAccess}
            className="px-8 py-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm uppercase tracking-wider transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 focus:ring-offset-[#120A20]"
          >
            Grant Access
          </button>
          <button onClick={handleLeaveRoom} className="mt-4 text-xs text-white/50 hover:text-white underline">Cancel & Leave</button>
        </div>
      )}

      {(() => {
        const remotePeers = peers.slice(0, 3);
        const mediaOf = (p) => (sfuEnabled ? p : (peerMedia.get(p.socketId) || {}));
        const qualityOf = (p) => (sfuEnabled ? p.quality : connectionQuality.get(p.socketId)) || 'unknown';
        const speakerId = sfuEnabled ? (livekit.activeSpeakers?.[0] || null) : activeSpeakerId;
        const guestLabel = (p, i) => (p.country ? `Guest · ${countryName(p.country)}` : `Guest ${i + 1}`);
        const openSeats = Math.max(0, 3 - remotePeers.length);
        const callPhase = !joinedRoom ? (queuePos != null ? 'queue' : 'creating') : participantCount <= 1 ? 'waiting' : 'live';
        const reconnectingAll = (sfuEnabled && livekit.reconnecting) || p2pHealth === 'failed';
        const connTone = reconnectingAll ? 'bad' : connLevel >= 4 ? 'good' : connLevel >= 2 ? 'fair' : 'bad';
        const connText = reconnectingAll ? 'Reconnecting…' : connLevel >= 4 ? 'Stable connection' : connLevel >= 2 ? 'Unstable connection' : 'Poor connection';
        const panelOpen = !chatCollapsed;
        const roomName = roomMeta.roomTitle || roomTitle;
        const inviteBtn = (
          <button type="button" className="hl-btn hl-btn--primary hl-gtile__invite" onClick={copyRoomLink}>
            <MmIcon name={inviteCopied ? 'check' : 'link'} size={16} /> {inviteCopied ? 'Link copied' : 'Copy invite link'}
          </button>
        );
        const openPanel = (tab) => {
          setSideTab(tab);
          if (chatCollapsed) toggleGroupChat();
        };

        const tiles = (
          <div className={`hl-ggrid hl-ggrid--n${1 + remotePeers.length}`}>
            <VideoTile
              deskStyle
              isMe
              label="You"
              stream={outboundStream}
              isActiveSpeaker={speakerId === 'local'}
              handRaised={handRaised}
              isMuted={muted}
              cameraOff={cameraOff}
              screenSharing={isScreenSharing && !sfuEnabled}
              isHost={isHost}
            />
            {remotePeers.map((p, i) => {
              const m = mediaOf(p);
              return (
                <VideoTile
                  key={p.socketId}
                  deskStyle
                  label={guestLabel(p, i)}
                  stream={p.stream}
                  isActiveSpeaker={speakerId === p.socketId}
                  quality={qualityOf(p)}
                  handRaised={remoteRaisedHands.has(p.socketId)}
                  country={p.country}
                  isMuted={!!m.muted}
                  cameraOff={!!m.cameraOff}
                  screenSharing={!!m.screenSharing}
                  reconnecting={reconnectingPeers.has(p.socketId)}
                />
              );
            })}
            {Array.from({ length: openSeats }).map((_, i) => (
              <VideoTile
                key={`empty-${i}`}
                deskStyle
                isEmpty
                emptyHint={i === 0 ? (callPhase === 'waiting' ? 'Waiting for people to join' : 'Someone can still join') : ''}
                emptyAction={i === 0 ? inviteBtn : null}
              />
            ))}
          </div>
        );

        const participantsList = (
          <ul className="hl-plist" aria-label="Participants">
            <li className="hl-plist__row">
              <span className="hl-plist__avatar">Y</span>
              <span className="hl-plist__name">You{isHost ? <em> · Host</em> : null}</span>
              <span className="hl-plist__icons">
                <MmIcon name={muted ? 'micOff' : 'mic'} size={15} className={muted ? 'is-off' : ''} />
                <MmIcon name={cameraOff ? 'cameraOff' : 'camera'} size={15} className={cameraOff ? 'is-off' : ''} />
              </span>
            </li>
            {remotePeers.map((p, i) => {
              const m = mediaOf(p);
              return (
                <li key={p.socketId} className={`hl-plist__row${speakerId === p.socketId ? ' is-speaking' : ''}`}>
                  <span className="hl-plist__avatar">{p.country ? <CountryFlag country={p.country} size={16} /> : 'G'}</span>
                  <span className="hl-plist__name">{guestLabel(p, i)}{remoteRaisedHands.has(p.socketId) ? ' ✋' : ''}</span>
                  <span className="hl-plist__icons">
                    <MmIcon name={m.muted ? 'micOff' : 'mic'} size={15} className={m.muted ? 'is-off' : ''} />
                    <MmIcon name={m.cameraOff ? 'cameraOff' : 'camera'} size={15} className={m.cameraOff ? 'is-off' : ''} />
                    <button type="button" className="hl-plist__report" onClick={() => { setReportTargetSid(p.socketId); setShowReportModal(true); }} aria-label={`Report ${guestLabel(p, i)}`}>
                      <MmIcon name="flag" size={14} />
                    </button>
                  </span>
                </li>
              );
            })}
            {Array.from({ length: openSeats }).map((_, i) => (
              <li key={`open-${i}`} className="hl-plist__row hl-plist__row--open">
                <span className="hl-plist__avatar"><MmIcon name="userPlus" size={15} /></span>
                <span className="hl-plist__name">Open seat</span>
              </li>
            ))}
            <li className="hl-plist__invite">
              <button type="button" className="hl-btn hl-btn--ghost" onClick={copyRoomLink}><MmIcon name="link" size={16} /> {inviteCopied ? 'Link copied' : 'Copy invite link'}</button>
            </li>
          </ul>
        );

        const visibleMsgs = messages.filter((m) => !m.system || isMatchStatus(m));
        const chatBody = (
          <>
            <div id="group-video-chat-messages" className="mm-group-desk-chat__messages hl-gchat__messages custom-scrollbar">
              <GroupChatFadeNotice text={chatNotice} noticeKey={chatNoticeKey} />
              {visibleMsgs.length === 0 && (
                <div className="hl-gchat__empty">
                  <span aria-hidden>👋</span>
                  <p>No messages yet</p>
                  <span>Say hi to the group — messages disappear when the room ends.</span>
                </div>
              )}
              {messages.map((m, i) => (
                <GroupDeskChatRow key={m.id || i} m={m} isMe={!m.system && m.socketId === socket?.id} />
              ))}
              {strangerTyping && (
                <div className="mm-group-mobile-chat__typing">
                  Someone is typing
                  <span className="mm-desk-chat__typing-dots"><span /><span /><span /></span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="mm-group-desk-chat__input-row hl-gchat__input-row">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => { setChatInput(e.target.value); emitGroupTyping(); }}
                onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                className="mm-group-desk-chat__input hl-gchat__input"
                placeholder="Message the group…"
                aria-label="Message the group"
              />
              <button type="button" className="hl-icon-btn" onClick={() => setShowEmojiPicker((v) => !v)} aria-label="Emoji"><MmIcon name="smile" size={18} /></button>
              <button type="button" onClick={() => sendMessage()} className="hl-icon-btn hl-gchat__send" aria-label="Send message" disabled={!chatInput.trim()}>
                <MmIcon name="send" size={18} />
              </button>
            </div>
          </>
        );

        return (
          <div ref={callRootRef} className={`hl-gcall${panelOpen ? ' hl-gcall--panel' : ''}`}>
            <nav className="hl-gside" aria-label="Helloooo">
              <HellooooBrand size="sm" className="hl-gside__brand" />
              <button type="button" className="hl-gside__item" onClick={() => setShowLeaveConfirm(true)}><MmIcon name="home" size={18} /> Home</button>
              <button type="button" className="hl-gside__item is-active" aria-current="page"><MmIcon name="users" size={18} /> Group Chat</button>
              {onFindNewPod && <button type="button" className="hl-gside__item" onClick={() => setShowLeaveConfirm('explore')}><MmIcon name="compass" size={18} /> Explore</button>}
              <button type="button" className="hl-gside__item" onClick={() => setPremiumOpen(true)}><MmIcon name="crown" size={18} /> Premium</button>
              <button type="button" className="hl-gside__item" onClick={() => setShowDevicePicker(true)}><MmIcon name="settings" size={18} /> Settings</button>
              <button type="button" className="hl-gside__item" onClick={() => setInfoSheet('groupHelp')}><MmIcon name="help" size={18} /> Help</button>
              <div className="hl-gside__me">
                <span className="hl-plist__avatar">Y</span>
                <span>
                  <strong>You</strong>
                  <small>Anonymous{myCountry ? ` · ${countryName(myCountry)}` : ''}</small>
                </span>
              </div>
            </nav>

            <section className="hl-gstage" aria-label="Group video">
              <header className="hl-ghead">
                <button type="button" className="hl-icon-btn hl-ghead__back" onClick={() => setShowLeaveConfirm(true)} aria-label="Leave room">
                  <MmIcon name="back" size={18} />
                </button>
                <div className="hl-ghead__title">
                  <h1>Group Chat <span>· {participantCount} {participantCount === 1 ? 'Person' : 'People'}</span></h1>
                  <p>
                    <span className={`hl-ghead__conn hl-ghead__conn--${connTone}`}><DeskSignalBars level={reconnectingAll ? 1 : connLevel} /> {connText}</span>
                    <span className="hl-ghead__room">#{roomName}</span>
                    <span className="hl-ghead__seats">{participantCount}/{Math.min(4, roomMeta.maxSize || 4)} seats{roomMeta.isPrivate ? ' · private' : ''}</span>
                    <span className="hl-ghead__timer">{formatTimerLong(connectedSecs)}</span>
                  </p>
                </div>
                <div className="hl-ghead__actions">
                  {!isCreator && peers.some((p) => p.isCreator) && (
                    <button type="button" className="hl-btn hl-btn--yellow" onClick={() => setShowGiftDrawer(true)}><MmIcon name="gift" size={16} /> Gift</button>
                  )}
                  {isCreator && (
                    <CoinBadge balance={balance} streak={streak} canClaim={canClaim} nextClaim={nextClaim ?? 0} claimCoins={claimCoins} registered={registered} currentActiveSeconds={currentActiveSeconds} isCreator={isCreator} />
                  )}
                  <button type="button" className="hl-btn hl-btn--ghost hl-ghead__share" onClick={shareInviteLink}><MmIcon name="share" size={16} /> <span>Share</span></button>
                  <button type="button" className="hl-btn hl-btn--ghost hl-ghead__copy" onClick={copyRoomLink}><MmIcon name={inviteCopied ? 'check' : 'copy'} size={16} /> <span>{inviteCopied ? 'Copied' : 'Copy invite'}</span></button>
                  <button type="button" className="hl-icon-btn hl-ghead__fs" onClick={toggleFullscreen} aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}><MmIcon name={isFullscreen ? 'fullscreenExit' : 'fullscreen'} size={18} /></button>
                  <button type="button" className="hl-icon-btn" onClick={() => setShowReportModal(true)} aria-label="Safety and report"><MmIcon name="shield" size={18} /></button>
                  <button type="button" className="hl-icon-btn" onClick={() => setShowDevicePicker(true)} aria-label="Settings"><MmIcon name="settings" size={18} /></button>
                </div>
              </header>

              {(isHost || roomMeta.creatorHost) && (isCreator || roomMeta.creatorHost) && (
                <div className="hl-ghost-tools mm-group-host-tools">
                  {roomMeta.creatorHost && <CreatorVerifiedMark show handle={roomMeta.creatorHost.handle} />}
                  {isHost && isCreator && (
                    <>
                      <button type="button" onClick={() => socket.emit('group-video:configure', { roomId: roomIdRef.current || roomId, branded: true, roomTitle: displayInterest })}>
                        Brand as creator room
                      </button>
                      <button type="button" onClick={() => socket.emit('group-video:configure', { roomId: roomIdRef.current || roomId, isPrivate: !roomMeta.isPrivate })}>
                        {roomMeta.isPrivate ? 'Make public' : `Make private${videoPricing.enabled ? ` · ${priceLabel(videoPricing, videoPricing.groupVideo.privateRoomCoins)}` : ''}`}
                      </button>
                    </>
                  )}
                </div>
              )}

              <div className="hl-gstage__body">
                {isRecording && isCreator && <RecordingIndicator />}
                {youtubeLive.isLive && isCreator && (
                  <div className="hl-gstage__live"><span className="hl-pill hl-pill--live">LIVE</span></div>
                )}
                <FloatingVideoReactions reactions={localReactions.map((r) => ({ id: r.id, emoji: r.emoji, x: r.x, y: r.y }))} />
                {callPhase === 'waiting' && (
                  <div className="hl-gwait" role="status">
                    <strong>You’re the first one here</strong>
                    <span>Share the invite link — up to 3 more people can join this room.</span>
                  </div>
                )}
                {callPhase === 'creating' && (
                  <div className="hl-gwait" role="status">
                    <span className="hl-dot hl-dot--search" aria-hidden />
                    <strong>Creating your room…</strong>
                  </div>
                )}
                {callPhase === 'queue' && (
                  <div className="hl-gwait" role="status">
                    <strong>All rooms for #{roomName} are full</strong>
                    <span>You’re #{queuePos} in line — we’ll seat you as soon as a spot opens.</span>
                  </div>
                )}
                {reconnectingAll && (
                  <div className="hl-gwait hl-gwait--warn" role="status">
                    <strong>Reconnecting…</strong>
                    <span>Your connection dropped. Hang tight, or refresh your camera.</span>
                    <button type="button" className="hl-btn hl-btn--ghost" onClick={requestMediaAccess}>Refresh camera</button>
                  </div>
                )}
                {tiles}
                <div className="hl-gtoasts" aria-live="polite">
                  {callToasts.map((t) => (
                    <div key={t.id} className={`hl-gtoast hl-gtoast--${t.tone}`}>{t.text}</div>
                  ))}
                </div>
              </div>

              <footer className="hl-gdock" aria-label="Call controls">
                <button type="button" className="hl-gdock__btn hl-gdock__btn--wide-only" onClick={copyRoomLink}>
                  <span className="hl-gdock__icon"><MmIcon name="userPlus" size={20} /></span><span className="hl-gdock__label">Invite</span>
                </button>
                <button type="button" className="hl-gdock__btn hl-gdock__btn--wide-only" onClick={shareInviteLink}>
                  <span className="hl-gdock__icon"><MmIcon name="link" size={20} /></span><span className="hl-gdock__label">Share link</span>
                </button>
                <button type="button" className={`hl-gdock__btn${muted ? ' is-off' : ''}`} onClick={toggleMute} aria-pressed={!muted} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}>
                  <span className="hl-gdock__icon"><MmIcon name={muted ? 'micOff' : 'mic'} size={20} /></span><span className="hl-gdock__label">{muted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button type="button" className={`hl-gdock__btn${cameraOff ? ' is-off' : ''}`} onClick={toggleCamera} aria-pressed={!cameraOff} aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
                  <span className="hl-gdock__icon"><MmIcon name={cameraOff ? 'cameraOff' : 'camera'} size={20} /></span><span className="hl-gdock__label">Camera</span>
                </button>
                <button type="button" className={`hl-gdock__btn hl-gdock__btn--wide-only${isScreenSharing ? ' is-active' : ''}`} onClick={startScreenShare} aria-pressed={isScreenSharing}>
                  <span className="hl-gdock__icon"><MmIcon name="screenShare" size={20} /></span><span className="hl-gdock__label">{isScreenSharing ? 'Stop share' : 'Share screen'}</span>
                </button>
                <button type="button" className={`hl-gdock__btn${panelOpen ? ' is-active' : ''}`} onClick={() => { setSideTab('chat'); toggleGroupChat(); }} aria-pressed={panelOpen}>
                  <span className="hl-gdock__icon relative"><MmIcon name="chat" size={20} />{chatUnread > 0 && chatCollapsed && <span className="hl-gdock__badge">{chatUnread > 9 ? '9+' : chatUnread}</span>}</span><span className="hl-gdock__label">Chat</span>
                </button>
                <button type="button" className="hl-gdock__btn hl-gdock__btn--wide-only" onClick={toggleFullscreen}>
                  <span className="hl-gdock__icon"><MmIcon name={isFullscreen ? 'fullscreenExit' : 'fullscreen'} size={20} /></span><span className="hl-gdock__label">Fullscreen</span>
                </button>
                <button type="button" className="hl-gdock__btn" onClick={() => setShowMoreMenu(true)} aria-label="More options">
                  <span className="hl-gdock__icon"><MmIcon name="more" size={20} /></span><span className="hl-gdock__label">More</span>
                </button>
                {isCreator && (
                  <>
                    <button type="button" className={`hl-gdock__btn hl-gdock__btn--wide-only${isRecording ? ' is-live' : ''}`} onClick={isRecording ? stopRecording : startRecording}>
                      <span className="hl-gdock__icon"><span className={`hl-rec-dot${isRecording ? ' is-on' : ''}`} /></span><span className="hl-gdock__label">Record</span>
                    </button>
                    <button type="button" className={`hl-gdock__btn hl-gdock__btn--wide-only${youtubeLive.isLive ? ' is-live' : ''}`} onClick={() => (youtubeLive.isLive ? stopYoutubeLive() : setShowLiveModal(true))}>
                      <span className="hl-gdock__icon"><MmIcon name="broadcast" size={20} /></span><span className="hl-gdock__label">{youtubeLive.isLive ? 'Live' : 'Go live'}</span>
                    </button>
                    <button type="button" className="hl-gdock__btn hl-gdock__btn--wide-only" onClick={() => setShowRenameModal(true)}>
                      <span className="hl-gdock__icon"><MmIcon name="tag" size={20} /></span><span className="hl-gdock__label">Topic</span>
                    </button>
                  </>
                )}
                <button type="button" className="hl-gdock__btn hl-gdock__btn--leave" onClick={() => setShowLeaveConfirm(true)}>
                  <span className="hl-gdock__icon"><MmIcon name="leave" size={20} /></span><span className="hl-gdock__label">Leave</span>
                </button>
              </footer>
            </section>

            {panelOpen && (
              <aside ref={chatPanelRef} className="hl-gpanel" aria-label="Chat and participants">
                <div className="hl-gpanel__tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={sideTab === 'chat'} className={sideTab === 'chat' ? 'is-active' : ''} onClick={() => setSideTab('chat')}>Chat</button>
                  <button type="button" role="tab" aria-selected={sideTab === 'people'} className={sideTab === 'people' ? 'is-active' : ''} onClick={() => setSideTab('people')}>Participants <span className="hl-gpanel__count">{participantCount}</span></button>
                  {PHASE_3_PRO.miniChatGames && (roomIdRef.current || roomId) && (
                    <button type="button" className="hl-gpanel__game" onClick={() => setShowGameModal(true)} title="Mini game" aria-label="Mini game">🎲</button>
                  )}
                  <button type="button" className="hl-icon-btn hl-gpanel__close" onClick={toggleGroupChat} aria-label="Close panel"><MmIcon name="close" size={16} /></button>
                </div>
                {sideTab === 'chat' ? chatBody : participantsList}
              </aside>
            )}

            {isCreator && isMobile && (
              <div className="mm-group-mobile-creator-bar">
                {EMOJIS_3D.slice(0, 4).map((e) => (
                  <button
                    key={e.char}
                    type="button"
                    onClick={() => {
                      if (balance < 5) { showChatNotice('⚠️ Requires 5 Nuts'); return; }
                      socket.emit('send-3d-emoji', { emoji: e, roomId: roomIdProp || roomIdRef.current });
                    }}
                    className="mm-group-mobile-creator-bar__btn"
                    title={`${e.char} (5 Mana)`}
                  >
                    <img src={e.url} className="w-6 h-6" alt={e.char} />
                  </button>
                ))}
              </div>
            )}

            {showLeaveConfirm && (
              <div className="hl-sheet" role="dialog" aria-modal="true" aria-labelledby="hl-leave-title" onClick={() => setShowLeaveConfirm(false)} onKeyDown={(e) => { if (e.key === 'Escape') setShowLeaveConfirm(false); }}>
                <div className="hl-sheet__card hl-card hl-leave" onClick={(e) => e.stopPropagation()}>
                  <h2 id="hl-leave-title">{showLeaveConfirm === 'explore' ? 'Leave and find a new room?' : 'Leave the room?'}</h2>
                  <p>{participantCount > 1 ? 'The others can keep talking without you.' : 'Your room closes when you leave.'}</p>
                  <div className="hl-leave__actions">
                    <button type="button" className="hl-btn hl-btn--ghost" autoFocus onClick={() => setShowLeaveConfirm(false)}>Stay</button>
                    <button type="button" className="hl-btn hl-btn--danger" onClick={() => { const explore = showLeaveConfirm === 'explore'; setShowLeaveConfirm(false); if (explore && onFindNewPod) onFindNewPod(); else handleLeaveRoom(); }}>
                      <MmIcon name="leave" size={16} /> {showLeaveConfirm === 'explore' ? 'Find new room' : 'Leave room'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {roomNotice && (
              <div className="hl-sheet hl-sheet--center" role="alertdialog" aria-modal="true" aria-labelledby="hl-room-notice">
                <div className="hl-sheet__card hl-card hl-leave">
                  <h2 id="hl-room-notice">{roomNotice.kind === 'full' ? 'This room is full' : 'This room has ended'}</h2>
                  <p>{roomNotice.kind === 'full' ? 'Group video rooms hold up to 4 people. Taking you back…' : roomNotice.message}</p>
                  <div className="hl-leave__actions">
                    <button type="button" className="hl-btn hl-btn--primary" onClick={() => { setRoomNotice(null); finishLeaveRoom(); }}>Back to Helloooo</button>
                  </div>
                </div>
              </div>
            )}

            {infoSheet && <InfoSheet kind={infoSheet} onClose={() => setInfoSheet(null)} />}
            {premiumOpen && <PremiumSheet isPro={!!isPro} onClose={() => setPremiumOpen(false)} />}
          </div>
        );
      })()}

  {/* MINIMAL RENAME OVERLAY — Inline focus */ }
  {
    isCreator && showRenameModal && (
      <div className="absolute top-20 left-1/2 -translate-x-1/2 z-[260] w-72 bg-[#1a1d21]/95 backdrop-blur-3xl border border-white/10 rounded-3xl p-5 shadow-2xl animate-fade-in flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h5 className="text-[10px] font-black uppercase tracking-widest text-amber-500">Specialize Topic (25c)</h5>
          <span className="text-[8px] font-bold text-white/20">ENTER TO APPLY</span>
        </div>
        <input
          autoFocus
          type="text"
          maxLength={25}
          value={renameInput}
          onChange={(e) => setRenameInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (balance < 25) { showChatNotice('⚠️ Insufficient Mana'); return; }
              socket.emit('rename-group-room', { roomId: roomIdProp || roomIdRef.current, newInterest: renameInput.trim() });
              setShowRenameModal(false);
            }
            if (e.key === 'Escape') setShowRenameModal(false);
          }}
          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm font-bold text-white focus:border-amber-500 outline-none transition-all"
          placeholder="e.g. Gaming, Tech..."
        />
        <div className="flex gap-2">
          <button onClick={() => setShowRenameModal(false)} className="flex-1 py-2.5 rounded-xl bg-white/5 text-[9px] font-black uppercase tracking-widest text-white/50 hover:bg-white/10">Back</button>
          <button
            onClick={() => {
              if (balance < 25) { showChatNotice('⚠️ Insufficient Mana'); return; }
              socket.emit('rename-group-room', { roomId: roomIdProp || roomIdRef.current, newInterest: renameInput.trim() });
              setShowRenameModal(false);
            }}
            className="flex-1 py-2.5 rounded-xl bg-amber-500 text-black text-[9px] font-black uppercase tracking-widest shadow-lg shadow-amber-500/20"
          >Apply Now</button>
        </div>
      </div>
    )
  }

      <NvidiaCopilotToast
        prompt={unique.copilotPrompt}
        onUse={() => unique.applyCopilotToInput(setChatInput)}
        onDismiss={unique.dismissCopilot}
      />

      <ReportSafetyModal
        open={showReportModal}
        onClose={() => setShowReportModal(false)}
        onSubmit={submitGroupReport}
        prepend={reportParticipantPicker}
        title="Report (anonymous)"
      />

      <ConversationRatingModal open={showRating} onClose={() => { setShowRating(false); finishLeaveRoom(); }} onRate={handleRateConversation} title="Rate this pod?" />
      <VideoMoreSheet
        open={showMoreMenu}
        onClose={() => setShowMoreMenu(false)}
        isMobile={isMobile}
        isTranslatorActive={isTranslatorActive}
        onToggleTranslate={() => setIsTranslatorActive((v) => !v)}
        isScreenSharing={isScreenSharing}
        onToggleScreenShare={startScreenShare}
        onFlipCamera={() => setFacingMode((p) => (p === 'user' ? 'environment' : 'user'))}
        onOpenDevices={() => setShowDevicePicker(true)}
        onCopyLink={copyRoomLink}
        onHandRaise={toggleHandRaise}
        handRaised={handRaised}
        onTip={() => setShowTipModal(true)}
        onHidePip={() => setPipHidden((h) => !h)}
        pipHidden={pipHidden}
        onCyclePipSize={cyclePipSize}
        pipSize={pipSize}
        showGames
        balance={balance}
        onRoomBoost={isCreator ? () => {
          if (balance < 25) { showChatNotice('⚠️ Need 25 Nuts'); return; }
          spendCoins(socket, 'room-boost').then((paid) => {
            showChatNotice(paid.ok ? 'Pod boosted in public room browser!' : `⚠️ ${paid.error || 'Boost failed'}`);
          });
        } : undefined}
        onToggleFaceBlur={() => {
          setFaceBlur((prev) => {
            const next = !prev;
            try { localStorage.setItem('mm_face_blur', next ? '1' : '0'); } catch { /* ignore */ }
            return next;
          });
        }}
        faceBlur={faceBlur}
        faceBlurLoading={faceBlurLoading}
        peerOptions={peers.map((p) => ({ id: p.socketId, label: p.nickname || 'User' }))}
        onPinPeer={(id) => setPinnedId(id)}
        onPinLocal
        pinnedId={pinnedId}
      />
      <DevicePickerSheet
        open={showDevicePicker}
        onClose={() => setShowDevicePicker(false)}
        videoDevices={videoDevices}
        audioDevices={audioDevices}
        selectedVideoId=""
        selectedAudioId=""
        onSelectVideo={() => showChatNotice('Switch camera in system settings or flip button')}
        onSelectAudio={() => showChatNotice('Audio device saved for next session')}
      />
      <TipCreatorModal
        open={showTipModal}
        onClose={() => { setShowTipModal(false); setTipTargetSid(null); }}
        onTip={(amount) => sendTip(amount, tipTargetSid || peers.find((p) => p.isCreator)?.socketId)}
        balance={balance}
        creatorName={peers.find((p) => p.socketId === tipTargetSid)?.nickname || peers.find((p) => p.isCreator)?.nickname}
      />

      {needCoins && (
        <div className="mm-need-coins" role="status">
          <p>{needCoins.message || 'Not enough Nuts for that room option.'}</p>
          <button type="button" className="mm-need-coins-free" onClick={() => setNeedCoins(null)}>Dismiss</button>
        </div>
      )}
      <GiftDrawer
        socket={socket}
        roomId={roomIdProp || roomIdRef.current}
        giftMode="group"
        members={peers.map((p) => ({
          socketId: p.socketId,
          nickname: p.nickname,
          isCreator: p.isCreator,
          role: p.isCreator ? 'host' : 'listener',
        }))}
        coins={balance}
        open={showGiftDrawer}
        onClose={() => setShowGiftDrawer(false)}
        initialTarget={peers.find((p) => p.isCreator)?.socketId || null}
      />

      {showProfileHandle && (
        <div className="mm-modal-overlay z-[3000]" onClick={() => setShowProfileHandle(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <CreatorProfilePopup handle={showProfileHandle} onClose={() => setShowProfileHandle(null)} />
          </div>
        </div>
      )}

      {PHASE_3_PRO.miniChatGames && (
        <MiniChatGameModal
          open={showGameModal}
          onClose={() => setShowGameModal(false)}
          onSendPrompt={(text) => sendMessage(text)}
        />
      )}

      <CreatorLiveModal
        open={showLiveModal}
        onClose={() => setShowLiveModal(false)}
        isLive={youtubeLive.isLive}
        onStart={startYoutubeLive}
        onStop={() => { stopYoutubeLive(); setShowLiveModal(false); }}
      />
    </div>
  );
}

function PiPLocalVideo({ stream, mirrorSelf = true }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return undefined;
    return attachStreamToVideo(el, stream);
  }, [stream]);
  if (!stream) return <div className="w-full h-full flex items-center justify-center bg-indigo-500/20 text-2xl">🙋</div>;
  return (
    <div className="relative w-full h-full">
      <video ref={ref} autoPlay muted playsInline className={`w-full h-full object-cover ${mirrorSelf ? '-scale-x-100' : ''}`} />
      <div className="absolute top-2 left-2 z-50 flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
      </div>
      <div className="absolute bottom-2 right-2 z-50 text-[10px] font-bold text-white/70">You</div>
    </div>
  );
}

function RemoteVideoTile({ stream, socketId }) {
  const ref = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasVideo, setHasVideo] = useState(true);
  const playCountRef = useRef(0);
  const retryTimersRef = useRef([]);

  // Clear pending retry timers on unmount
  useEffect(() => () => {
    retryTimersRef.current.forEach(clearTimeout);
    retryTimersRef.current = [];
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    const videoTracks = stream.getVideoTracks();
    const hasActiveVideo = videoTracks.some(t => t.readyState === 'live' && t.enabled);
    setHasVideo(videoTracks.length > 0 && hasActiveVideo);

    if (!hasActiveVideo && videoTracks.length === 0) {
      setHasVideo(false);
      return;
    }
    if (!hasActiveVideo) {
      const check = () => {
        if (stream.getVideoTracks().some(t => t.readyState === 'live' && t.enabled)) {
          setHasVideo(true);
          el.srcObject = stream;
          el.play().catch(() => { });
        } else retryTimersRef.current.push(setTimeout(check, 300));
      };
      retryTimersRef.current.push(setTimeout(check, 300));
      return;
    }
    el.srcObject = stream;
    const tryPlay = async () => {
      try {
        if (el.paused) { await el.play(); setIsPlaying(true); }
      } catch (e) {
        if (playCountRef.current < 5) { playCountRef.current++; retryTimersRef.current.push(setTimeout(tryPlay, 500)); }
      }
    };
    tryPlay();
    const onUnmute = () => { setIsPlaying(true); tryPlay(); };
    stream.getTracks().forEach((t) => { t.enabled = true; t.addEventListener('unmute', onUnmute); });
    return () => stream.getTracks().forEach((t) => t.removeEventListener('unmute', onUnmute));
  }, [stream]);

  if (!stream) return null;

  return (
    <div className="absolute inset-0 w-full h-full bg-[#120A20] overflow-hidden">
      <video ref={ref} autoPlay playsInline className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${isPlaying && hasVideo ? 'opacity-100' : 'opacity-0'}`} />

      {(!isPlaying || !hasVideo) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-indigo-500/10">
          {!isPlaying && hasVideo ? (
            <>
              <div className="w-10 h-10 rounded-full border-2 border-indigo-500/30 border-t-indigo-500 animate-spin" />
              <p className="text-[8px] font-black uppercase tracking-widest text-indigo-400/50">Connecting...</p>
            </>
          ) : (
            <>
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-indigo-500/20 border-2 border-indigo-500/40 flex items-center justify-center text-3xl sm:text-4xl">👤</div>
              <span className="text-[10px] font-bold text-white/60 uppercase tracking-widest">Camera off</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
