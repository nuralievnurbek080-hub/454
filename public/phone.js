const statusEl = document.getElementById('status');
const connectBtn = document.getElementById('connectBtn');
const sessionInput = document.getElementById('sessionId');
const streamTypeSelect = document.getElementById('streamType');
const localVideo = document.getElementById('localVideo');
const eventLog = document.getElementById('eventLog');

let peerConnection;
let localStream;
let currentSessionId;

function setStatus(message) {
  statusEl.textContent = message;
}

function appendEventLog(message) {
  const now = new Date().toLocaleTimeString();
  const old = eventLog.textContent === 'Нет событий...' ? '' : `${eventLog.textContent}\n`;
  eventLog.textContent = `${old}[${now}] ${message}`;
}

async function createStream() {
  const streamType = streamTypeSelect.value;
  if (streamType === 'display') {
    return navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  }

  return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
}

async function apiPost(path, body) {
  await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function startPolling() {
  setInterval(async () => {
    if (!currentSessionId) {
      return;
    }

    const response = await fetch(`/api/poll?sessionId=${encodeURIComponent(currentSessionId)}&role=phone`);
    const data = await response.json();
    if (data.status) {
      setStatus(data.status);
    }

    for (const item of data.items || []) {
      if (item.type === 'webrtc-answer') {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(item.payload.sdp));
        setStatus('Соединение установлено');
      }

      if (item.type === 'webrtc-ice-candidate' && item.payload.candidate) {
        try {
          await peerConnection.addIceCandidate(new RTCIceCandidate(item.payload.candidate));
        } catch (_e) {
          // ignore stale candidates
        }
      }

      if (item.type === 'control-event') {
        const event = item.payload.event;
        appendEventLog(`${event.type} x:${event.x ?? '-'} y:${event.y ?? '-'} ${event.note ?? ''}`);
      }
    }
  }, 1000);
}

function ensurePeerConnection(sessionId) {
  peerConnection = new RTCPeerConnection();

  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      apiPost('/api/send', {
        sessionId,
        to: 'tablet',
        type: 'webrtc-ice-candidate',
        payload: { candidate: event.candidate },
      });
    }
  };

  localStream.getTracks().forEach((track) => {
    peerConnection.addTrack(track, localStream);
  });
}

connectBtn.addEventListener('click', async () => {
  connectBtn.disabled = true;
  currentSessionId = sessionInput.value.trim();

  if (!currentSessionId) {
    setStatus('Введите Session ID');
    connectBtn.disabled = false;
    return;
  }

  try {
    localStream = await createStream();
    localVideo.srcObject = localStream;

    await apiPost('/api/join', { sessionId: currentSessionId, role: 'phone' });
    setStatus('Телефон подключен. Ждем планшет...');

    ensurePeerConnection(currentSessionId);

    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);

    await apiPost('/api/send', {
      sessionId: currentSessionId,
      to: 'tablet',
      type: 'webrtc-offer',
      payload: { sdp: offer },
    });
  } catch (error) {
    setStatus(`Ошибка: ${error.message}`);
    connectBtn.disabled = false;
  }
});

startPolling();
