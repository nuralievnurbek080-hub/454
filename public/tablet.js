const statusEl = document.getElementById('status');
const connectBtn = document.getElementById('connectBtn');
const sessionInput = document.getElementById('sessionId');
const remoteVideo = document.getElementById('remoteVideo');
const tapBtn = document.getElementById('tapBtn');
const swipeBtn = document.getElementById('swipeBtn');

let peerConnection;
let currentSessionId;

function setStatus(message) {
  statusEl.textContent = message;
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

    const response = await fetch(`/api/poll?sessionId=${encodeURIComponent(currentSessionId)}&role=tablet`);
    const data = await response.json();
    if (data.status) {
      setStatus(data.status);
    }

    for (const item of data.items || []) {
      if (item.type === 'webrtc-offer') {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(item.payload.sdp));
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);

        await apiPost('/api/send', {
          sessionId: currentSessionId,
          to: 'phone',
          type: 'webrtc-answer',
          payload: { sdp: answer },
        });

        setStatus('Соединение установлено');
      }

      if (item.type === 'webrtc-ice-candidate' && item.payload.candidate) {
        try {
          await peerConnection.addIceCandidate(new RTCIceCandidate(item.payload.candidate));
        } catch (_e) {
          // ignore stale candidates
        }
      }
    }
  }, 1000);
}

connectBtn.addEventListener('click', async () => {
  currentSessionId = sessionInput.value.trim();
  if (!currentSessionId) {
    setStatus('Введите Session ID');
    return;
  }

  await apiPost('/api/join', { sessionId: currentSessionId, role: 'tablet' });
  setStatus('Планшет подключен. Ждем поток...');

  peerConnection = new RTCPeerConnection();

  peerConnection.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
  };

  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      apiPost('/api/send', {
        sessionId: currentSessionId,
        to: 'phone',
        type: 'webrtc-ice-candidate',
        payload: { candidate: event.candidate },
      });
    }
  };
});

function sendControlEvent(event) {
  if (!currentSessionId) {
    setStatus('Сначала подключитесь к session');
    return;
  }

  apiPost('/api/send', {
    sessionId: currentSessionId,
    to: 'phone',
    type: 'control-event',
    payload: { event },
  });
}

remoteVideo.addEventListener('pointerdown', (event) => {
  const rect = remoteVideo.getBoundingClientRect();
  const x = Number(((event.clientX - rect.left) / rect.width).toFixed(4));
  const y = Number(((event.clientY - rect.top) / rect.height).toFixed(4));

  sendControlEvent({ type: 'tap', x, y, note: 'pointerdown' });
});

tapBtn.addEventListener('click', () => {
  sendControlEvent({ type: 'tap', x: 0.5, y: 0.5, note: 'center button tap' });
});

swipeBtn.addEventListener('click', () => {
  sendControlEvent({
    type: 'swipe',
    from: { x: 0.1, y: 0.5 },
    to: { x: 0.9, y: 0.5 },
    note: 'left-to-right shortcut',
  });
});

startPolling();
