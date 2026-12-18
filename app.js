const API_BASE_URL = "https://api.seankim428.site";

// 전역 상태 관리
const state = {
  config: {
    eventId: "EVT-2026-01",
    gateId: "GATE-01",
    actorId: "user-01",
    bearerToken: "",
    gateApiKey: ""
  },
  tickets: [],
  capturedFrames: [], // base64 JPEG 문자열 배열 (접두사 제외)
  activeChallenge: null,
  activeEntry: null,  // { entry_id, command_id, ticket_id }
  activeStream: null,
  gateBarOpen: false,
  logs: []
};

document.addEventListener("DOMContentLoaded", () => {
  loadSavedConfig();
  initConfigBar();
  initTabs();
  initTicketSection();
  initRegistrationSection();
  initGateSection();
  initHelpdeskSection();
  initDashboardSection();
  initSensorSection();

  // 초기 티켓 ID 자동 제안
  document.getElementById("ticket-id-input").value = `T-${Math.floor(1000 + Math.random() * 9000)}`;
  addLog("프론트엔드 초기화 완료 (Target: " + API_BASE_URL + ")");
});

// ==========================================
// 공통 유틸리티 (헤더 생성, UUID, 에러 파싱, 카메라 해제)
// ==========================================
function generateUUID() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getBearerHeaders(extra = {}) {
  const raw = state.config.bearerToken.trim();
  const authValue = raw.startsWith("Bearer ") ? raw : `Bearer ${raw}`;
  return {
    "Content-Type": "application/json",
    ...(raw ? { Authorization: authValue } : {}),
    ...extra
  };
}

function getGateHeaders(extra = {}) {
  const raw = state.config.gateApiKey.trim();
  // OpenAPI 명세(GateApiKey): X-Gate-Api-Key: Bearer <api-key>
  const keyValue = raw.startsWith("Bearer ") ? raw : `Bearer ${raw}`;
  return {
    "Content-Type": "application/json",
    ...(raw ? { "X-Gate-Api-Key": keyValue } : {}),
    ...extra
  };
}

async function parseErrorResponse(res) {
  try {
    const data = await res.json();
    if (Array.isArray(data.detail)) {
      return data.detail.map((d) => `${d.loc?.join(".")}: ${d.msg}`).join(", ");
    }
    return data.detail || data.error_message || data.message || JSON.stringify(data);
  } catch {
    return `HTTP ${res.status} ${res.statusText}`;
  }
}

function stopCameraStreams() {
  if (state.activeStream) {
    state.activeStream.getTracks().forEach((track) => track.stop());
    state.activeStream = null;
  }
}

function addLog(msg) {
  const time = new Date().toLocaleTimeString();
  state.logs.unshift(`[${time}] ${msg}`);
  const logList = document.getElementById("log-list");
  if (logList) {
    logList.innerHTML = state.logs.map((l) => `<li>${l}</li>`).join("");
  }
}

// ==========================================
// 0. 상단 API 설정 및 서버 헬스체크 (/ready)
// ==========================================
function loadSavedConfig() {
  const saved = localStorage.getItem("facepass_config");
  if (saved) {
    Object.assign(state.config, JSON.parse(saved));
  }
  document.getElementById("cfg-event-id").value = state.config.eventId;
  document.getElementById("cfg-gate-id").value = state.config.gateId;
  document.getElementById("cfg-actor-id").value = state.config.actorId;
  document.getElementById("cfg-bearer-token").value = state.config.bearerToken;
  document.getElementById("cfg-gate-key").value = state.config.gateApiKey;
}

function initConfigBar() {
  document.getElementById("btn-save-config").addEventListener("click", () => {
    state.config.eventId = document.getElementById("cfg-event-id").value.trim();
    state.config.gateId = document.getElementById("cfg-gate-id").value.trim();
    state.config.actorId = document.getElementById("cfg-actor-id").value.trim();
    state.config.bearerToken = document.getElementById("cfg-bearer-token").value.trim();
    state.config.gateApiKey = document.getElementById("cfg-gate-key").value.trim();

    localStorage.setItem("facepass_config", JSON.stringify(state.config));
    addLog("API 연동 설정이 로컬에 저장되었습니다.");
    alert("설정이 저장되었습니다.");
  });

  document.getElementById("btn-check-health").addEventListener("click", async () => {
    const statusBadge = document.getElementById("server-status");
    try {
      const res = await fetch(`${API_BASE_URL}/ready`);
      const data = await res.json();
      if (res.ok) {
        statusBadge.textContent = "정상 연결";
        statusBadge.className = "status-tag open";
        addLog(`서버 Readiness 확인 완료: ${JSON.stringify(data)}`);
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      statusBadge.textContent = "연결 실패";
      statusBadge.className = "status-tag close";
      addLog(`서버 연결 실패: ${err.message}`);
    }
  });
}

// ==========================================
// 1. 탭 전환 로직
// ==========================================
function initTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const contents = document.querySelectorAll(".tab-content");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      buttons.forEach((b) => b.classList.remove("active"));
      contents.forEach((c) => c.classList.remove("active"));

      btn.classList.add("active");
      document.getElementById(`tab-${target}`).classList.add("active");
    });
  });
}

// ==========================================
// 2. 시연용 예매 서버 (API 1, API 3, API 8)
// ==========================================
function initTicketSection() {
  const form = document.getElementById("form-ticket");

  // API 1: 티켓 import
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const ticketId = document.getElementById("ticket-id-input").value.trim();
    const userName = document.getElementById("ticket-user").value.trim();
    const seat = document.getElementById("ticket-seat").value.trim();

    const payload = [
      {
        ticket_id: ticketId,
        event_id: state.config.eventId,
        purchased_at: new Date().toISOString()
      }
    ];

    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/tickets/import`, {
        method: "POST",
        headers: getBearerHeaders(),
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errMsg = await parseErrorResponse(res);
        throw new Error(errMsg);
      }

      const data = await res.json();
      const itemResult = data.items?.[0];

      if (itemResult && itemResult.status === "error") {
        throw new Error(`${itemResult.error_code}: ${itemResult.error_message}`);
      }

      state.tickets.unshift({
        id: ticketId,
        name: userName,
        seat: seat,
        status: itemResult?.status === "duplicate" ? "이미 등록된 티켓" : "PENDING_FACE"
      });

      renderLocalTickets();
      document.getElementById("reg-ticket-id").value = ticketId;
      document.getElementById("ticket-id-input").value = `T-${Math.floor(1000 + Math.random() * 9000)}`;
      addLog(`[API 1] 티켓 Import 성공: ${ticketId} (${itemResult?.status})`);
    } catch (err) {
      addLog(`[API 1] 티켓 Import 실패: ${err.message}`);
      alert(`티켓 Import 실패: ${err.message}`);
    }
  });

  // API 3: 티켓 상태 조회
  document.getElementById("btn-lookup-ticket").addEventListener("click", async () => {
    const ticketId = document.getElementById("lookup-ticket-id").value.trim();
    if (!ticketId) return alert("조회할 티켓 ID를 입력하세요.");

    const resultBox = document.getElementById("ticket-lookup-result");
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/tickets/${encodeURIComponent(ticketId)}`, {
        method: "GET",
        headers: getBearerHeaders()
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      resultBox.classList.remove("hidden");
      resultBox.textContent = JSON.stringify(data, null, 2);
      addLog(`[API 3] 티켓 조회 완료: ${ticketId} → ${data.status}`);
    } catch (err) {
      resultBox.classList.remove("hidden");
      resultBox.textContent = `조회 실패: ${err.message}`;
      addLog(`[API 3] 티켓 조회 실패: ${err.message}`);
    }
  });
}

function renderLocalTickets() {
  const tbody = document.getElementById("ticket-list");
  tbody.innerHTML = state.tickets
    .map(
      (t) => `
      <tr>
        <td><strong>${t.id}</strong></td>
        <td>${t.name}</td>
        <td>${t.seat}</td>
        <td>${t.status}</td>
        <td>
          <button class="btn secondary sm" onclick="selectForRegister('${t.id}')">등록선택</button>
          <button class="btn danger sm" onclick="cancelTicket('${t.id}')">예매취소(API 8)</button>
        </td>
      </tr>
    `
    )
    .join("");
}

window.selectForRegister = function (ticketId) {
  document.getElementById("reg-ticket-id").value = ticketId;
  document.querySelector('.tab-btn[data-tab="register"]').click();
};

// API 8: 티켓 취소
window.cancelTicket = async function (ticketId) {
  if (!confirm(`${ticketId} 티켓을 취소하시겠습니까?`)) return;

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/tickets/${encodeURIComponent(ticketId)}/cancel`, {
      method: "POST",
      headers: getBearerHeaders({ "Idempotency-Key": generateUUID() }),
      body: JSON.stringify({ reason: "USER_CANCELLED_DEMO" })
    });

    if (!res.ok) throw new Error(await parseErrorResponse(res));

    const data = await res.json();
    const local = state.tickets.find((t) => t.id === ticketId);
    if (local) local.status = data.ticket_status;
    renderLocalTickets();
    addLog(`[API 8] 티켓 취소 완료: ${ticketId} → ${data.ticket_status}`);
  } catch (err) {
    addLog(`[API 8] 티켓 취소 실패: ${err.message}`);
    alert(`티켓 취소 실패: ${err.message}`);
  }
};

// ==========================================
// 3. 사용자 등록 & 프레임 수집 (API 12 & API 2)
// ==========================================
function initRegistrationSection() {
  const video = document.getElementById("reg-webcam");
  const canvas = document.getElementById("reg-canvas");
  const ctx = canvas.getContext("2d");
  const btnCam = document.getElementById("btn-reg-cam");
  const btnCapture = document.getElementById("btn-reg-capture");
  const btnClear = document.getElementById("btn-reg-clear");
  const btnChallenge = document.getElementById("btn-issue-challenge");
  const btnSubmit = document.getElementById("btn-register-submit");
  const countEl = document.getElementById("reg-frame-count");
  const challengeBanner = document.getElementById("challenge-info");

  btnCam.addEventListener("click", async () => {
    stopCameraStreams();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      state.activeStream = stream;
      video.srcObject = stream;
      btnCapture.disabled = false;
      addLog("등록용 카메라 스트림 시작됨");
    } catch (err) {
      alert("카메라 접근 실패: " + err.message);
    }
  });

  btnCapture.addEventListener("click", () => {
    if (state.capturedFrames.length >= 20) {
      return alert("최대 20장까지만 수집할 수 있습니다.");
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const base64Data = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    state.capturedFrames.push(base64Data);

    countEl.textContent = state.capturedFrames.length;
    btnClear.disabled = false;
    updateRegisterSubmitState();
    addLog(`프레임 캡처 완료 (누적 ${state.capturedFrames.length}장)`);
  });

  btnClear.addEventListener("click", () => {
    state.capturedFrames = [];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    countEl.textContent = "0";
    btnClear.disabled = true;
    updateRegisterSubmitState();
  });

  // API 12: 등록 동작 과제(챌린지) 발급
  btnChallenge.addEventListener("click", async () => {
    const ticketId = document.getElementById("reg-ticket-id").value.trim();
    if (!ticketId) return alert("티켓 ID를 먼저 입력하세요.");

    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/registrations/challenges`, {
        method: "POST",
        headers: getBearerHeaders(),
        body: JSON.stringify({ ticket_id: ticketId })
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      state.activeChallenge = data;

      challengeBanner.classList.remove("hidden");
      challengeBanner.innerHTML = `
        <strong>챌린지 발급 완료</strong> (ID: ${data.challenge_id})<br/>
        수행 동작: <strong>${(data.actions || []).join(", ") || "정면 응시"}</strong>
      `;
      updateRegisterSubmitState();
      addLog(`[API 12] 챌린지 발급 완료: ${data.challenge_id}`);
    } catch (err) {
      addLog(`[API 12] 챌린지 발급 실패: ${err.message}`);
      alert(`챌린지 발급 실패: ${err.message}`);
    }
  });

  // API 2: 얼굴 등록
  btnSubmit.addEventListener("click", async () => {
    const ticketId = document.getElementById("reg-ticket-id").value.trim();
    const evidenceRef = document.getElementById("reg-evidence-ref").value.trim();
    const agreed = document.getElementById("reg-consent-check").checked;

    if (!ticketId) return alert("티켓 ID를 입력하세요.");
    if (!agreed) return alert("생체정보 수집·이용 동의가 필요합니다.");
    if (!state.activeChallenge) return alert("먼저 챌린지를 발급받으세요.");
    if (state.capturedFrames.length === 0) return alert("최소 1장 이상의 프레임을 캡처하세요.");

    const payload = {
      challenge_id: state.activeChallenge.challenge_id,
      challenge_token: state.activeChallenge.challenge_token,
      actor_id: state.config.actorId,
      consent: {
        version: "v1.0",
        agreed_at: new Date().toISOString(),
        evidence_ref: evidenceRef || "CONSENT-DEFAULT"
      },
      frames: state.capturedFrames
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/tickets/${encodeURIComponent(ticketId)}/face`, {
        method: "PUT",
        headers: getBearerHeaders(),
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      const local = state.tickets.find((t) => t.id === ticketId);
      if (local) local.status = data.status;
      renderLocalTickets();

      // 챌린지는 단회용이므로 초기화
      state.activeChallenge = null;
      updateRegisterSubmitState();

      addLog(`[API 2] 얼굴 등록 응답: ${ticketId} → ${data.status} (품질: ${data.quality_score})`);
      alert(`등록 처리 완료
상태: ${data.status}
안내: ${data.guidance || "정상 등록되었습니다."}`);
    } catch (err) {
      addLog(`[API 2] 얼굴 등록 실패: ${err.message}`);
      alert(`얼굴 등록 실패: ${err.message}`);
    }
  });

  function updateRegisterSubmitState() {
    btnSubmit.disabled = !(state.activeChallenge && state.capturedFrames.length > 0);
  }
}

// ==========================================
// 4. 게이트 1:N 인증 (API 4)
// ==========================================
function initGateSection() {
  const video = document.getElementById("gate-webcam");
  const canvas = document.getElementById("gate-canvas");
  const ctx = canvas.getContext("2d");
  const display = document.getElementById("gate-display");

  document.getElementById("btn-gate-cam").addEventListener("click", async () => {
    stopCameraStreams();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      state.activeStream = stream;
      video.srcObject = stream;
      addLog("게이트 카메라 스트림 시작됨");
    } catch (err) {
      alert("게이트 카메라 접근 실패: " + err.message);
    }
  });

  document.getElementById("btn-gate-verify").addEventListener("click", async () => {
    let framesToSend = [];

    // 게이트 카메라가 켜져 있으면 현재 화면을 즉시 캡처, 아니면 등록 탭에서 캡처된 프레임 활용
    if (video.srcObject && video.readyState >= 2) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const frame = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
      framesToSend = [frame];
    } else if (state.capturedFrames.length > 0) {
      framesToSend = [state.capturedFrames[state.capturedFrames.length - 1]];
    } else {
      return alert("게이트 카메라를 켜거나, 등록 탭에서 먼저 프레임을 캡처해주세요.");
    }

    const payload = {
      request_id: `REQ-${Date.now()}`,
      mode: "FACE_SEARCH",
      event_id: state.config.eventId,
      gate_id: state.config.gateId,
      captured_at: new Date().toISOString(),
      frames: framesToSend
    };

    try {
      display.className = "gate-status-display";
      display.textContent = "얼굴 인식 검증 중...";

      const res = await fetch(`${API_BASE_URL}/api/v1/gate/verify`, {
        method: "POST",
        headers: getGateHeaders({ "Idempotency-Key": generateUUID() }),
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      document.getElementById("gate-res-code").textContent = data.verification_result;
      document.getElementById("gate-res-ticket").textContent = data.ticket_id || "미식별";
      document.getElementById("gate-res-guidance").textContent = data.guidance || "없음";
      document.getElementById("gate-res-entry").textContent = data.entry_id;

      if (data.verification_result === "MATCH") {
        display.className = "gate-status-display pass";
        display.innerHTML = `PASS - 통과하십시오<br/><small>Ticket: ${data.ticket_id}</small>`;
        setBarStatus(true);

        // 센서 시뮬레이터(API 5 / API 6)에서 사용할 활성 예약 정보 저장
        setActiveEntry({
          entry_id: data.entry_id,
          command_id: data.command_id || `CMD-${Date.now()}`,
          ticket_id: data.ticket_id
        });

        const local = state.tickets.find((t) => t.id === data.ticket_id);
        if (local) local.status = data.ticket_status || "RESERVED";
        renderLocalTickets();

        addLog(`[API 4] 게이트 인증 성공(MATCH): Ticket=${data.ticket_id}, Entry=${data.entry_id}`);
      } else {
        display.className = "gate-status-display fail";
        display.innerHTML = `FAIL - ${data.verification_result}<br/><small>안내: ${data.guidance || "보조 창구 문의"}</small>`;
        setBarStatus(false);
        addLog(`[API 4] 게이트 인증 거절: ${data.verification_result} (Guidance: ${data.guidance})`);
      }
    } catch (err) {
      display.className = "gate-status-display fail";
      display.textContent = "통신 오류 발생";
      setBarStatus(false);
      addLog(`[API 4] 게이트 인증 에러: ${err.message}`);
      alert(`게이트 인증 요청 실패: ${err.message}`);
    }
  });
}

// ==========================================
// 5. 보조 창구 (API 10 & Face Reviews)
// ==========================================
function initHelpdeskSection() {
  // API 10: 보조 입장 예약
  document.getElementById("btn-manual-reserve").addEventListener("click", async () => {
    const ticketId = document.getElementById("manual-ticket-id").value.trim();
    const reason = document.getElementById("manual-reason").value;

    if (!ticketId) return alert("티켓 ID를 입력하세요.");

    const payload = {
      request_id: `MANUAL-${Date.now()}`,
      ticket_id: ticketId,
      gate_id: "HELPDESK-01",
      reason: reason
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/gate/manual`, {
        method: "POST",
        headers: getBearerHeaders({ "Idempotency-Key": generateUUID() }),
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      setActiveEntry({
        entry_id: data.entry_id,
        command_id: `MANUAL-CMD-${Date.now()}`,
        ticket_id: data.ticket_id
      });
      setBarStatus(true);

      const local = state.tickets.find((t) => t.id === ticketId);
      if (local) local.status = data.ticket_status;
      renderLocalTickets();

      addLog(`[API 10] 보조 입장 예약 완료: Ticket=${ticketId}, Entry=${data.entry_id}`);
      alert(`보조 입장 예약이 완료되었습니다.\nEntry ID: ${data.entry_id}`);
    } catch (err) {
      addLog(`[API 10] 보조 입장 예약 실패: ${err.message}`);
      alert(`보조 입장 예약 실패: ${err.message}`);
    }
  });

  // 중복 검토 목록 조회 (GET /api/v1/events/{event_id}/face-reviews)
  document.getElementById("btn-load-reviews").addEventListener("click", async () => {
    const tbody = document.getElementById("review-list");
    try {
      const url = `${API_BASE_URL}/api/v1/events/${encodeURIComponent(state.config.eventId)}/face-reviews?status=PENDING&limit=20`;
      const res = await fetch(url, {
        method: "GET",
        headers: getBearerHeaders()
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      const reviews = data.reviews || [];

      if (reviews.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">대기 중인 중복 검토 건이 없습니다.</td></tr>`;
        return;
      }

      tbody.innerHTML = reviews
        .map(
          (r) => `
          <tr>
            <td>${r.review_id}</td>
            <td>${r.ticket_id}</td>
            <td>${r.duplicate_similarity ?? "-"}</td>
            <td>${r.status} (v${r.version})</td>
            <td>
              <button class="btn success sm" onclick="decideReview('${r.review_id}', 'APPROVE', ${r.version})">승인</button>
              <button class="btn danger sm" onclick="decideReview('${r.review_id}', 'REJECT', ${r.version})">반려</button>
            </td>
          </tr>
        `
        )
        .join("");

      addLog(`중복 검토 목록 조회 완료 (${reviews.length}건)`);
    } catch (err) {
      addLog(`중복 검토 목록 조회 실패: ${err.message}`);
      alert(`목록 조회 실패: ${err.message}`);
    }
  });
}

window.decideReview = async function (reviewId, decision, expectedVersion) {
  const reason = prompt(`${decision} 처리 사유를 입력하세요:`, "현장 신분증 대조 확인 완료");
  if (!reason) return;

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/face-reviews/${encodeURIComponent(reviewId)}/decision`, {
      method: "POST",
      headers: getBearerHeaders({ "Idempotency-Key": generateUUID() }),
      body: JSON.stringify({
        decision: decision,
        reason: reason,
        expected_version: expectedVersion
      })
    });

    if (!res.ok) throw new Error(await parseErrorResponse(res));

    const data = await res.json();
    addLog(`중복 검토 결정 완료: ${reviewId} → ${data.status} (Ticket: ${data.ticket_status})`);
    document.getElementById("btn-load-reviews").click();
  } catch (err) {
    addLog(`중복 검토 결정 실패: ${err.message}`);
    alert(`검토 결정 실패: ${err.message}`);
  }
};

// ==========================================
// 6. 대시보드 (API 7: 행사 입장 기록 조회)
// ==========================================
function initDashboardSection() {
  document.getElementById("btn-load-entries").addEventListener("click", async () => {
    const statusFilter = document.getElementById("filter-entry-status").value;
    const tbody = document.getElementById("entries-list");

    const params = new URLSearchParams({ limit: "50" });
    if (statusFilter) params.append("entry_status", statusFilter);

    try {
      const url = `${API_BASE_URL}/api/v1/events/${encodeURIComponent(state.config.eventId)}/entries?${params.toString()}`;
      const res = await fetch(url, {
        method: "GET",
        headers: getBearerHeaders()
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      const entries = data.entries || [];

      document.getElementById("metric-total").textContent = entries.length;
      document.getElementById("metric-passed").textContent = entries.filter((e) => e.entry_status === "COMPLETED").length;
      document.getElementById("metric-waiting").textContent = entries.filter((e) => e.entry_status === "RESERVED").length;

      if (entries.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">조회된 입장 기록이 없습니다.</td></tr>`;
        return;
      }

      tbody.innerHTML = entries
        .map(
          (e) => `
          <tr>
            <td>${e.entry_id}</td>
            <td>${e.ticket_id || "-"}</td>
            <td>${e.gate_id}</td>
            <td>${e.verification_result}</td>
            <td><strong>${e.entry_status}</strong></td>
            <td>${new Date(e.created_at).toLocaleString()}</td>
          </tr>
        `
        )
        .join("");

      addLog(`[API 7] 입장 기록 조회 완료 (${entries.length}건)`);
    } catch (err) {
      addLog(`[API 7] 입장 기록 조회 실패: ${err.message}`);
      alert(`입장 기록 조회 실패: ${err.message}`);
    }
  });
}

// ==========================================
// 7. 통과 센서 시뮬레이터 (API 5 & API 6)
// ==========================================
function initSensorSection() {
  document.getElementById("btn-ir-entry").addEventListener("click", () => {
    addLog("센서: 진입 IR 센서 감지됨");
  });

  // API 5: 실제 입장 완료 (SENSOR)
  document.getElementById("btn-ir-exit").addEventListener("click", async () => {
    if (!state.activeEntry) {
      return alert("현재 예약(MATCH 또는 보조 승인)된 입장 건이 없습니다.");
    }

    const { entry_id, command_id, ticket_id } = state.activeEntry;
    const payload = {
      completion_type: "SENSOR",
      command_id: command_id,
      sensor_event_id: `SENS-${Date.now()}`,
      passed_at: new Date().toISOString()
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/gate/entries/${encodeURIComponent(entry_id)}/complete`, {
        method: "POST",
        headers: getBearerHeaders(),
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      addLog(`[API 5] 센서 통과 완료 커밋: Entry=${entry_id}, Ticket=${data.ticket_id} (${data.ticket_status})`);

      const local = state.tickets.find((t) => t.id === ticket_id);
      if (local) local.status = data.ticket_status;
      renderLocalTickets();

      setActiveEntry(null);
      setBarStatus(false);
      resetGateDisplay();
      alert(`입장 완료 처리되었습니다. (${data.ticket_status})`);
    } catch (err) {
      addLog(`[API 5] 입장 완료 커밋 실패: ${err.message}`);
      alert(`입장 완료 처리 실패: ${err.message}`);
    }
  });

  // API 6: 입장 예약 취소 (미통과)
  document.getElementById("btn-entry-cancel").addEventListener("click", async () => {
    if (!state.activeEntry) {
      return alert("취소할 활성 입장 예약 건이 없습니다.");
    }

    const { entry_id, ticket_id } = state.activeEntry;
    const payload = {
      reason: "NO_PASSAGE",
      passage_confirmed_absent: true
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/gate/entries/${encodeURIComponent(entry_id)}/cancel`, {
        method: "POST",
        headers: getBearerHeaders(),
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error(await parseErrorResponse(res));

      const data = await res.json();
      addLog(`[API 6] 미통과 예약 해제 완료: Entry=${entry_id} → 티켓 복원(${data.ticket_status})`);

      const local = state.tickets.find((t) => t.id === ticket_id);
      if (local) local.status = data.ticket_status;
      renderLocalTickets();

      setActiveEntry(null);
      setBarStatus(false);
      resetGateDisplay();
      alert(`입장 예약이 취소되었습니다. (티켓 상태 복원: ${data.ticket_status})`);
    } catch (err) {
      addLog(`[API 6] 입장 예약 취소 실패: ${err.message}`);
      alert(`예약 취소 실패: ${err.message}`);
    }
  });
}

function setActiveEntry(entryObj) {
  state.activeEntry = entryObj;
  document.getElementById("sim-entry-id").textContent = entryObj ? entryObj.entry_id : "없음";
  document.getElementById("sim-command-id").textContent = entryObj ? entryObj.command_id : "없음";
  document.getElementById("sim-ticket-id").textContent = entryObj ? entryObj.ticket_id : "없음";
}

function setBarStatus(open) {
  state.gateBarOpen = open;
  const barTag = document.getElementById("bar-status");
  if (open) {
    barTag.textContent = "열림 (OPEN)";
    barTag.className = "status-tag open";
  } else {
    barTag.textContent = "닫힘 (CLOSED)";
    barTag.className = "status-tag close";
  }
}

function resetGateDisplay() {
  const display = document.getElementById("gate-display");
  display.className = "gate-status-display";
  display.innerHTML = `<p class="gate-msg">카메라 앞에 서주세요</p>`;
}
