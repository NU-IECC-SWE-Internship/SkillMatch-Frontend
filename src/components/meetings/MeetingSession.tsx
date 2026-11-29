import React, { useState, useEffect, useRef } from 'react';
import { useWebRTC } from '../../hooks/useWebRTC';
import './Meetings.css';

export interface MeetingSessionProps {
  meetingId: number;
  roomUrl?: string;
  token?: string;
  startTs: number;
  endTs: number;
  noTimeLimit?: boolean;
  partnerName?: string;
  meetingStatus?: string;
  onLeaveTemporarily?: () => void;
  onEndCall?: () => void;
  onLeave?: () => void;
}

const MeetingSession: React.FC<MeetingSessionProps> = ({
  meetingId,
  startTs,
  endTs,
  noTimeLimit = false,
  partnerName,
  meetingStatus,
  onLeaveTemporarily,
  onEndCall,
  onLeave,
}) => {
  const [now, setNow] = useState<number>(Date.now());
  const displayName = partnerName || 'Your partner';
  const [partnerNotice, setPartnerNotice] = useState<{
    type: 'temporary_leave' | 'ended_call' | 'rejoined';
    message: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (meetingStatus === 'COMPLETED') {
      setPartnerNotice({
        type: 'ended_call',
        message: `${displayName} has ended the call.`,
      });
    }
  }, [meetingStatus, displayName]);

  const FIVE_MINUTES = 5 * 60 * 1000;
  const canJoin = noTimeLimit || now >= startTs - FIVE_MINUTES;
  const isOver = !noTimeLimit && now > endTs;

  const {
    localVideoRef,
    remoteVideoRef,
    isAudioMuted,
    isVideoDisabled,
    isScreenSharing,
    connectionStatus,
    hasRemoteStream,
    isPartnerPresent,
    error: rtcError,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    sendSignalMessage,
  } = useWebRTC({
    meetingId,
    enabled: canJoin && !isOver,
    onPartnerJoined: (username) => {
      setPartnerNotice({
        type: 'rejoined',
        message: `${username || displayName} joined the room!`,
      });
      setTimeout(() => {
        setPartnerNotice((curr) => (curr?.type === 'rejoined' ? null : curr));
      }, 5000);
    },
    onPartnerLeft: (username) => {
      setPartnerNotice({
        type: 'temporary_leave',
        message: `${username || displayName} stepped out temporarily.`,
      });
    },
    onPartnerEndedCall: () => {
      setPartnerNotice({
        type: 'ended_call',
        message: `${displayName} has ended the call.`,
      });
    },
  });

  const handleLeaveTemporarily = () => {
    try {
      sendSignalMessage({ type: 'user-left' });
    } catch {
      // ignore
    }
    if (onLeaveTemporarily) {
      onLeaveTemporarily();
    } else if (onLeave) {
      onLeave();
    }
  };

  const handleEndCall = () => {
    try {
      sendSignalMessage({ type: 'call-ended' });
    } catch {
      // ignore
    }
    if (onEndCall) {
      onEndCall();
    } else if (onLeave) {
      onLeave();
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  if (isOver) {
    return (
      <div className="meeting-session-page">
        <div className="session-status-card">
          <div className="session-status-icon">🏁</div>
          <h2>This session has ended</h2>
          <p>The scheduled time for this skill swap has concluded.</p>
          <button onClick={handleEndCall} className="btn-schedule">
            Return to Meetings
          </button>
        </div>
      </div>
    );
  }

  if (!canJoin) {
    const minutesLeft = Math.max(1, Math.ceil((startTs - FIVE_MINUTES - now) / 60000));
    return (
      <div className="meeting-session-page">
        <div className="session-status-card">
          <div className="session-status-icon">⏳</div>
          <h2>You're Early!</h2>
          <p>
            The video swap room opens 5 minutes before scheduled start.<br />
            Room unlocks in{' '}
            <span className="countdown-highlight">
              {minutesLeft} minute{minutesLeft > 1 ? 's' : ''}
            </span>.
          </p>
          <button onClick={handleLeaveTemporarily} className="btn-secondary">
            &larr; Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="meeting-session-page">
      <div className="session-topbar">
        <div className="session-brand-info">
          <h1 className="session-title">SkillMatch Video Swap</h1>
          <span className="session-tag">P2P Encrypted</span>
        </div>
        <div className="session-actions">
          <button
            type="button"
            onClick={handleLeaveTemporarily}
            className="btn-leave-temporary"
            title="Step out of the meeting without ending it. You can rejoin anytime."
          >
            Leave Temporarily
          </button>
          <button
            type="button"
            onClick={handleEndCall}
            className="btn-end-call"
            title="Finish the meeting session and submit your review."
          >
            End Call
          </button>
        </div>
      </div>

      {partnerNotice && (
        <div className={`session-notice-banner ${partnerNotice.type}`}>
          <div className="notice-content">
            <span className="notice-icon">
              {partnerNotice.type === 'ended_call'
                ? '🛑'
                : partnerNotice.type === 'rejoined'
                ? '👋'
                : '⏳'}
            </span>
            <span className="notice-text">{partnerNotice.message}</span>
          </div>
          {partnerNotice.type === 'ended_call' ? (
            <button type="button" onClick={handleEndCall} className="btn-notice-action">
              End Call & Rate
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPartnerNotice(null)}
              className="notice-dismiss-btn"
              aria-label="Dismiss notice"
            >
              &times;
            </button>
          )}
        </div>
      )}

      {rtcError && (
        <div className="session-notice-banner ended_call">
          <div className="notice-content">
            <span className="notice-icon">⚠️</span>
            <span className="notice-text">{rtcError}</span>
          </div>
        </div>
      )}

      <div ref={containerRef} className="daily-frame-wrapper webrtc-session-wrapper">
        <div className="webrtc-room-container">
          {/* Main Remote Video View */}
          <div className="remote-video-container">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`remote-video-element ${hasRemoteStream && connectionStatus === 'connected' ? 'active' : 'hidden'}`}
            />
            {(!hasRemoteStream || connectionStatus !== 'connected') && (
              <div className="remote-waiting-state">
                <div className="remote-avatar-circle">
                  {displayName.charAt(0).toUpperCase()}
                </div>
                <h3 className="remote-waiting-title">
                  {connectionStatus === 'connecting'
                    ? `Connecting with ${displayName}...`
                    : isPartnerPresent
                    ? `Connecting with ${displayName}...`
                    : `Waiting for ${displayName} to join...`}
                </h3>
                <p className="remote-waiting-subtitle">
                  {connectionStatus === 'connecting'
                    ? 'Exchanging network routes and establishing peer connection...'
                    : isPartnerPresent
                    ? 'Partner joined! Starting video call...'
                    : 'Your camera is ready. As soon as your partner enters, video will connect directly.'}
                </p>
                <div className="waiting-spinner-pulse" />
              </div>
            )}
          </div>

          {/* Picture-in-Picture Local Video View */}
          <div className="local-video-pip">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`local-video-element ${isVideoDisabled ? 'hidden' : ''}`}
            />
            {isVideoDisabled && (
              <div className="local-camera-off-badge">
                <span>Camera Off</span>
              </div>
            )}
            <div className="local-pip-label">
              <span>You {isAudioMuted ? '🔇' : ''}</span>
            </div>
          </div>

          {/* Bottom Floating Control Bar */}
          <div className="webrtc-controls-bar">
            {/* Audio Toggle */}
            <button
              type="button"
              onClick={toggleAudio}
              className={`control-btn ${isAudioMuted ? 'control-btn-danger' : 'control-btn-default'}`}
              title={isAudioMuted ? 'Unmute Microphone' : 'Mute Microphone'}
              aria-label={isAudioMuted ? 'Unmute' : 'Mute'}
            >
              {isAudioMuted ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="1" y1="1" x2="23" y2="23" />
                  <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                  <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
                  <line x1="12" y1="19" x2="12" y2="23" />
                  <line x1="8" y1="23" x2="16" y2="23" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="23" />
                  <line x1="8" y1="23" x2="16" y2="23" />
                </svg>
              )}
            </button>

            {/* Video Toggle */}
            <button
              type="button"
              onClick={toggleVideo}
              className={`control-btn ${isVideoDisabled ? 'control-btn-danger' : 'control-btn-default'}`}
              title={isVideoDisabled ? 'Turn On Camera' : 'Turn Off Camera'}
              aria-label={isVideoDisabled ? 'Turn On Camera' : 'Turn Off Camera'}
            >
              {isVideoDisabled ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m4 0h5a2 2 0 0 1 2 2v3.34l4-2.67v8l-2-1.33" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="23 7 16 12 23 17 23 7" />
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </svg>
              )}
            </button>

            {/* Screen Share Toggle */}
            <button
              type="button"
              onClick={toggleScreenShare}
              className={`control-btn control-btn-screenshare ${isScreenSharing ? 'control-btn-active' : 'control-btn-default'}`}
              title={isScreenSharing ? 'Stop Screen Sharing' : 'Share Screen'}
              aria-label={isScreenSharing ? 'Stop Screen Sharing' : 'Share Screen'}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                <line x1="8" y1="21" x2="16" y2="21" />
                <line x1="12" y1="17" x2="12" y2="21" />
              </svg>
            </button>

            {/* Fullscreen Toggle */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="control-btn control-btn-fullscreen control-btn-default"
              title="Toggle Fullscreen"
              aria-label="Toggle Fullscreen"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
              </svg>
            </button>

            {/* Connection Status Indicator */}
            <div className={`connection-status-pill status-${connectionStatus}`}>
              <span className="status-dot" />
              <span className="status-text">
                {connectionStatus === 'connected'
                  ? 'Connected (P2P)'
                  : connectionStatus === 'connecting'
                  ? 'Connecting...'
                  : hasRemoteStream
                  ? 'Active'
                  : 'Ready'}
              </span>
            </div>

            {/* End Call Button */}
            <button
              type="button"
              onClick={handleEndCall}
              className="control-btn control-btn-end"
              title="End Call"
              aria-label="End Call"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
                <line x1="23" y1="1" x2="1" y2="23" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MeetingSession;
