import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebSocket } from './useWebSocket';
import { RTC_CONFIG } from '../services/webrtcConfig';

export interface UseWebRTCOptions {
  meetingId: number;
  enabled?: boolean;
  onPartnerJoined?: (username?: string) => void;
  onPartnerLeft?: (username?: string) => void;
  onPartnerEndedCall?: () => void;
}

export interface UseWebRTCReturn {
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>;
  isAudioMuted: boolean;
  isVideoDisabled: boolean;
  isScreenSharing: boolean;
  connectionStatus: 'idle' | 'connecting' | 'connected' | 'disconnected' | 'failed';
  hasRemoteStream: boolean;
  isPartnerPresent: boolean;
  error: string | null;
  toggleAudio: () => void;
  toggleVideo: () => void;
  toggleScreenShare: () => Promise<void>;
  sendSignalMessage: (data: unknown) => void;
}

interface SignalingMessage {
  type: string;
  senderId?: number;
  username?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  noticeType?: string;
  message?: string;
}

export function useWebRTC({
  meetingId,
  enabled = true,
  onPartnerJoined,
  onPartnerLeft,
  onPartnerEndedCall,
}: UseWebRTCOptions): UseWebRTCReturn {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const iceCandidateQueue = useRef<RTCIceCandidateInit[]>([]);

  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoDisabled, setIsVideoDisabled] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<
    'idle' | 'connecting' | 'connected' | 'disconnected' | 'failed'
  >('idle');
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [isPartnerPresent, setIsPartnerPresent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onPartnerJoinedRef = useRef(onPartnerJoined);
  const onPartnerLeftRef = useRef(onPartnerLeft);
  const onPartnerEndedCallRef = useRef(onPartnerEndedCall);

  useEffect(() => {
    onPartnerJoinedRef.current = onPartnerJoined;
    onPartnerLeftRef.current = onPartnerLeft;
    onPartnerEndedCallRef.current = onPartnerEndedCall;
  }, [onPartnerJoined, onPartnerLeft, onPartnerEndedCall]);

  // Clean up PeerConnection
  const cleanupPeerConnection = useCallback(() => {
    if (peerConnectionRef.current) {
      peerConnectionRef.current.onicecandidate = null;
      peerConnectionRef.current.ontrack = null;
      peerConnectionRef.current.onconnectionstatechange = null;
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
    iceCandidateQueue.current = [];
    setHasRemoteStream(false);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  // Initialize Local Media Stream
  const initLocalStream = useCallback(async () => {
    if (localStreamRef.current) return localStreamRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      return stream;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Camera / microphone access denied.';
      setError(`Media access error: ${msg}`);
      throw err;
    }
  }, []);

  // Create PeerConnection instance
  const createPeerConnection = useCallback((sendSignal: (msg: unknown) => void) => {
    if (peerConnectionRef.current) {
      return peerConnectionRef.current;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionRef.current = pc;

    // Attach local stream tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    // ICE Candidate generation
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({
          type: 'ice-candidate',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    // Remote Track received
    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = event.streams[0];
        }
        setHasRemoteStream(true);
      }
    };

    // Connection state changes
    pc.onconnectionstatechange = () => {
      switch (pc.connectionState) {
        case 'connecting':
          setConnectionStatus('connecting');
          break;
        case 'connected':
          setConnectionStatus('connected');
          setError(null);
          break;
        case 'disconnected':
          setConnectionStatus('disconnected');
          break;
        case 'failed':
          setConnectionStatus('failed');
          setError('Peer connection failed. Check your network or firewall.');
          break;
        case 'closed':
          setConnectionStatus('idle');
          break;
      }
    };

    return pc;
  }, []);

  // Flush queued candidates once remote description is set
  const flushQueuedCandidates = async (pc: RTCPeerConnection) => {
    while (iceCandidateQueue.current.length > 0) {
      const candidateInit = iceCandidateQueue.current.shift();
      if (candidateInit) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
        } catch (e) {
          console.warn('Error adding queued ICE candidate:', e);
        }
      }
    }
  };

  // Handle Incoming WebSocket Signaling Messages
  const handleSignalingMessage = useCallback(
    async (data: SignalingMessage, sendSignal: (msg: unknown) => void) => {
      switch (data.type) {
        case 'user-joined': {
          setIsPartnerPresent(true);
          if (onPartnerJoinedRef.current) {
            onPartnerJoinedRef.current(data.username);
          }
          // The peer already in the room initiates the call
          try {
            await initLocalStream();
            cleanupPeerConnection();
            const pc = createPeerConnection(sendSignal);
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: true,
            });
            await pc.setLocalDescription(offer);
            sendSignal({
              type: 'offer',
              sdp: offer,
            });
          } catch (err) {
            console.error('Error creating offer:', err);
          }
          break;
        }

        case 'ready': {
          // Alternative handshake trigger
          setIsPartnerPresent(true);
          try {
            await initLocalStream();
            cleanupPeerConnection();
            const pc = createPeerConnection(sendSignal);
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: true,
            });
            await pc.setLocalDescription(offer);
            sendSignal({
              type: 'offer',
              sdp: offer,
            });
          } catch (err) {
            console.error('Error creating offer on ready:', err);
          }
          break;
        }

        case 'offer': {
          if (!data.sdp) return;
          setIsPartnerPresent(true);
          try {
            await initLocalStream();
            cleanupPeerConnection();
            const pc = createPeerConnection(sendSignal);
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            await flushQueuedCandidates(pc);

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({
              type: 'answer',
              sdp: answer,
            });
          } catch (err) {
            console.error('Error handling offer:', err);
          }
          break;
        }

        case 'answer': {
          if (!data.sdp || !peerConnectionRef.current) return;
          try {
            const pc = peerConnectionRef.current;
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            await flushQueuedCandidates(pc);
          } catch (err) {
            console.error('Error handling answer:', err);
          }
          break;
        }

        case 'ice-candidate': {
          if (!data.candidate) return;
          const pc = peerConnectionRef.current;
          if (pc && pc.remoteDescription && pc.remoteDescription.type) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
            } catch (err) {
              console.warn('Error adding ICE candidate:', err);
            }
          } else {
            iceCandidateQueue.current.push(data.candidate);
          }
          break;
        }

        case 'user-left': {
          setIsPartnerPresent(false);
          cleanupPeerConnection();
          if (onPartnerLeftRef.current) {
            onPartnerLeftRef.current(data.username);
          }
          break;
        }

        case 'call-ended': {
          setIsPartnerPresent(false);
          cleanupPeerConnection();
          if (onPartnerEndedCallRef.current) {
            onPartnerEndedCallRef.current();
          }
          break;
        }

        default:
          break;
      }
    },
    [initLocalStream, cleanupPeerConnection, createPeerConnection]
  );

  // Connect WebSocket via existing useWebSocket hook
  const { sendMessage } = useWebSocket<SignalingMessage>({
    endpoint: `/ws/meetings/${meetingId}/`,
    enabled,
    onOpen: () => {
      // Announce ready to room
      sendMessage({ type: 'ready' });
    },
    onMessage: (data) => {
      handleSignalingMessage(data, sendMessage);
    },
  });

  // Start local stream on mount
  useEffect(() => {
    if (!enabled) return;
    initLocalStream().catch(() => {});

    return () => {
      cleanupPeerConnection();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (screenTrackRef.current) {
        screenTrackRef.current.stop();
        screenTrackRef.current = null;
      }
    };
  }, [enabled, initLocalStream, cleanupPeerConnection]);

  // Controls: Audio Mute/Unmute
  const toggleAudio = useCallback(() => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setIsAudioMuted(!audioTrack.enabled);
      }
    }
  }, []);

  // Controls: Video On/Off
  const toggleVideo = useCallback(() => {
    if (localStreamRef.current) {
      const videoTrack = localStreamRef.current.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setIsVideoDisabled(!videoTrack.enabled);
      }
    }
  }, []);

  // Controls: Screen Share
  const stopScreenShare = useCallback(async () => {
    if (!screenTrackRef.current) return;
    screenTrackRef.current.stop();
    screenTrackRef.current = null;

    if (localStreamRef.current && peerConnectionRef.current) {
      const cameraTrack = localStreamRef.current.getVideoTracks()[0];
      if (cameraTrack) {
        const senders = peerConnectionRef.current.getSenders();
        const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(cameraTrack);
        }
      }
    }
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    setIsScreenSharing(false);
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharing) {
      await stopScreenShare();
      return;
    }

    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
      });
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenTrackRef.current = screenTrack;
      screenTrack.onended = () => {
        stopScreenShare();
      };

      if (peerConnectionRef.current) {
        const senders = peerConnectionRef.current.getSenders();
        const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(screenTrack);
        }
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = screenStream;
      }
      setIsScreenSharing(true);
    } catch (err) {
      console.warn('Screen share canceled or denied:', err);
    }
  }, [isScreenSharing, stopScreenShare]);

  const sendSignalMessage = useCallback(
    (data: unknown) => {
      sendMessage(data);
    },
    [sendMessage]
  );

  return {
    localVideoRef,
    remoteVideoRef,
    isAudioMuted,
    isVideoDisabled,
    isScreenSharing,
    connectionStatus,
    hasRemoteStream,
    isPartnerPresent,
    error,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    sendSignalMessage,
  };
}
