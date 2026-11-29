import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebSocket } from './useWebSocket';
import { RTC_CONFIG } from '../services/webrtcConfig';

export interface UseWebRTCOptions {  //inputs
  meetingId: number;
  enabled?: boolean;
  onPartnerJoined?: (username?: string) => void;
  onPartnerLeft?: (username?: string) => void;
  onPartnerEndedCall?: () => void;
}

export interface UseWebRTCReturn { //outputs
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
  senderId?: number; //sender random number
  clientId?: number; //client random number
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
  const localVideoRef = useRef<HTMLVideoElement | null>(null);  //ref for local video element
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null); //ref for remote video element

  const localStreamRef = useRef<MediaStream | null>(null);  //ref for local stream
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);  //ref for screen track
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);  //ref for peer connection
  const iceCandidateQueue = useRef<RTCIceCandidateInit[]>([]);  //ref for ice candidates
  
  // Unique client instance ID to deterministically decide who initiates the offer
  const myClientId = useRef<number>(Math.floor(Math.random() * 1000000)).current;
  const remoteClientIdRef = useRef<number | null>(null);
  const isInitiatorRef = useRef<boolean>(false);
  const hasStartedNegotiationRef = useRef<boolean>(false);
  const [isLocalStreamReady, setIsLocalStreamReady] = useState(false);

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

  // Clean up PeerConnection safely
  const cleanupPeerConnection = useCallback(() => {
    if (peerConnectionRef.current) {
      peerConnectionRef.current.onicecandidate = null;
      peerConnectionRef.current.ontrack = null;
      peerConnectionRef.current.onconnectionstatechange = null;
      peerConnectionRef.current.oniceconnectionstatechange = null;
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
    hasStartedNegotiationRef.current = false;
    isInitiatorRef.current = false;
    remoteClientIdRef.current = null;
    iceCandidateQueue.current = [];
    setHasRemoteStream(false);
    setConnectionStatus('idle');
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  // Deterministically attach tracks to peer connection: Audio FIRST, Video SECOND
  const attachTracksToPeerConnection = useCallback((pc: RTCPeerConnection, stream: MediaStream) => {
    const audioTrack = stream.getAudioTracks()[0];
    const videoTrack = stream.getVideoTracks()[0];
    const senders = pc.getSenders();

    if (audioTrack && !senders.some((s) => s.track === audioTrack)) {
      pc.addTrack(audioTrack, stream);
    }
    if (videoTrack && !senders.some((s) => s.track === videoTrack)) {
      pc.addTrack(videoTrack, stream);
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
      setIsLocalStreamReady(true);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
      if (peerConnectionRef.current) {
        attachTracksToPeerConnection(peerConnectionRef.current, stream);
      }
      return stream;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Camera / microphone access denied.';
      setError(`Media access error: ${msg}`);
      throw err;
    }
  }, [attachTracksToPeerConnection]);

  // Flush queued candidates once remote description is set
  const flushQueuedCandidates = async (pc: RTCPeerConnection) => {
    while (iceCandidateQueue.current.length > 0) {
      const candidateInit = iceCandidateQueue.current.shift();
      if (candidateInit && candidateInit.candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
        } catch (e) {
          console.warn('Error adding queued ICE candidate:', e);
        }
      }
    }
  };

  // Create PeerConnection instance with single track registration
  const getOrCreatePeerConnection = useCallback((sendSignal: (msg: unknown) => void) => {
    if (
      peerConnectionRef.current &&
      peerConnectionRef.current.signalingState !== 'closed'
    ) {
      if (localStreamRef.current) {
        attachTracksToPeerConnection(peerConnectionRef.current, localStreamRef.current);
      }
      return peerConnectionRef.current;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionRef.current = pc;

    // Attach local stream tracks deterministically
    if (localStreamRef.current) {
      attachTracksToPeerConnection(pc, localStreamRef.current);
    }

    // ICE Candidate generation
    pc.onicecandidate = (event) => {
      if (event.candidate && event.candidate.candidate) {
        sendSignal({
          type: 'ice-candidate',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    // Remote Track received
    pc.ontrack = (event) => {
      let stream = remoteVideoRef.current?.srcObject as MediaStream | null;
      if (!stream) {
        stream = event.streams && event.streams[0] ? event.streams[0] : new MediaStream();
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
        }
      }
      if (!stream.getTracks().some((t) => t.id === event.track.id)) {
        stream.addTrack(event.track);
      }

      if (remoteVideoRef.current) {
        const playPromise = remoteVideoRef.current.play();
        if (playPromise !== undefined) {
          playPromise.catch((e) => {
            if (e.name !== 'AbortError') {
              console.warn('Autoplay error handled:', e);
            }
          });
        }
      }
      setHasRemoteStream(true);
    };

    // Connection state changes
    const updateConnectionState = () => {
      const cState = pc.connectionState;
      const iceState = pc.iceConnectionState;

      if (cState === 'connected' || iceState === 'connected') {
        setConnectionStatus('connected');
        setError(null);
      } else if (cState === 'connecting' || iceState === 'checking') {
        setConnectionStatus('connecting');
      } else if (cState === 'failed' || iceState === 'failed') {
        setConnectionStatus('failed');
        setError('Direct P2P connection failed. Network or firewall blocked traffic.');
      } else if (cState === 'disconnected' || iceState === 'disconnected') {
        setConnectionStatus('disconnected');
      } else if (cState === 'closed') {
        setConnectionStatus('idle');
      }
    };

    pc.onconnectionstatechange = updateConnectionState;
    pc.oniceconnectionstatechange = updateConnectionState;

    return pc;
  }, [attachTracksToPeerConnection]);

  // Handle Incoming WebSocket Signaling Messages
  const handleSignalingMessage = useCallback(
    async (data: SignalingMessage, sendSignal: (msg: unknown) => void) => {
      switch (data.type) {
        case 'user-joined': {
          setIsPartnerPresent(true);
          if (onPartnerJoinedRef.current) {
            onPartnerJoinedRef.current(data.username);
          }
          // Only announce ready if local stream is already active
          if (localStreamRef.current) {
            sendSignal({ type: 'ready', clientId: myClientId });
          }
          break;
        }

        case 'ready': {
          setIsPartnerPresent(true);
          const remoteClientId = data.clientId || 0;
          remoteClientIdRef.current = remoteClientId;

          // Deterministic tie-breaker:
          // The peer with the smaller clientId becomes the Initiator (caller).
          // This guarantees that EXACTLY ONE peer creates the offer!
          const shouldInitiate = myClientId < remoteClientId;
          isInitiatorRef.current = shouldInitiate;

          if (
            shouldInitiate &&
            !hasStartedNegotiationRef.current &&
            localStreamRef.current &&
            (!peerConnectionRef.current || peerConnectionRef.current.signalingState === 'stable')
          ) {
            hasStartedNegotiationRef.current = true;
            try {
              const stream = await initLocalStream();
              const pc = getOrCreatePeerConnection(sendSignal);
              if (stream) {
                attachTracksToPeerConnection(pc, stream);
              }
              setConnectionStatus('connecting');

              const offer = await pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true,
              });
              await pc.setLocalDescription(offer);

              sendSignal({
                type: 'offer',
                sdp: offer,
                clientId: myClientId,
              });
            } catch (err) {
              console.error('Error creating offer on ready:', err);
              hasStartedNegotiationRef.current = false;
            }
          }
          break;
        }

        case 'offer': {
          if (!data.sdp) return;
          setIsPartnerPresent(true);
          hasStartedNegotiationRef.current = true;
          try {
            const stream = await initLocalStream();
            const pc = getOrCreatePeerConnection(sendSignal);
            if (stream) {
              attachTracksToPeerConnection(pc, stream);
            }

            // If we are in have-local-offer (rare collision), rollback if we are not the initiator
            if (pc.signalingState !== 'stable') {
              if (!isInitiatorRef.current) {
                await pc.setLocalDescription({ type: 'rollback' });
              } else {
                return; // Initiator ignores competing offer
              }
            }

            setConnectionStatus('connecting');
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            await flushQueuedCandidates(pc);

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            sendSignal({
              type: 'answer',
              sdp: answer,
              clientId: myClientId,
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
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
              await flushQueuedCandidates(pc);
            } else {
              console.warn(`Ignoring answer received in state: ${pc.signalingState}`);
            }
          } catch (err) {
            console.error('Error handling answer:', err);
          }
          break;
        }

        case 'ice-candidate': {
          if (!data.candidate || !data.candidate.candidate) return;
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
    [initLocalStream, cleanupPeerConnection, getOrCreatePeerConnection, attachTracksToPeerConnection, myClientId]
  );

  // Connect WebSocket via existing useWebSocket hook
  const { sendMessage, isConnected } = useWebSocket<SignalingMessage>({
    endpoint: `/ws/meetings/${meetingId}/`,
    enabled,
    onOpen: () => {
      // If local stream is already active, announce ready immediately
      if (localStreamRef.current) {
        sendMessage({ type: 'ready', clientId: myClientId });
      }
    },
    onMessage: (data) => {
      handleSignalingMessage(data, sendMessage);
    },
  });

  // When local stream becomes ready, announce readiness and initiate offer if we are initiator
  useEffect(() => {
    if (!isLocalStreamReady || !isConnected) return;

    // Announce to partner that we are ready with camera & mic
    sendMessage({ type: 'ready', clientId: myClientId });

    // If partner has already sent their ready ping and we are the initiator, start negotiation!
    if (
      remoteClientIdRef.current !== null &&
      myClientId < remoteClientIdRef.current &&
      !hasStartedNegotiationRef.current
    ) {
      hasStartedNegotiationRef.current = true;
      (async () => {
        try {
          const pc = getOrCreatePeerConnection(sendMessage);
          if (localStreamRef.current) {
            attachTracksToPeerConnection(pc, localStreamRef.current);
          }
          setConnectionStatus('connecting');

          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true,
          });
          await pc.setLocalDescription(offer);

          sendMessage({
            type: 'offer',
            sdp: offer,
            clientId: myClientId,
          });
        } catch (err) {
          console.error('Error initiating offer after local stream ready:', err);
          hasStartedNegotiationRef.current = false;
        }
      })();
    }
  }, [
    isLocalStreamReady,
    isConnected,
    myClientId,
    getOrCreatePeerConnection,
    attachTracksToPeerConnection,
    sendMessage,
  ]);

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
