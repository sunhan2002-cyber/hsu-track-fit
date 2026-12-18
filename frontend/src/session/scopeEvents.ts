/**
 * 같은 브라우저의 탭끼리 "세션이 바뀌었다"는 신호만 주고받는다(김우영 3a61425에서 시작, W1-FIX-GH-04에서 보낸 탭 표시 추가).
 * 신호에는 쿠키·학생 ID·소유자 ID를 넣지 않는다. 받은 쪽은 항상 서버에 현재 세션을 다시 묻는다.
 * `from`은 이 탭에서만 쓰는 임의 값이며, 자기가 보낸 신호를 걸러 낼 때만 쓴다.
 * `kind`(GH-R3-01): `start`는 새 세션 시작이다. 서버는 시작마다 새 소유자를 만들므로, 학생이 같아도 범위가 바뀐 것이다.
 * `switch`는 같은 세션 안의 학생 전환이다. 이전 형식 신호는 `unknown`으로 받는다.
 */
const channelName = "trackfit:session-changed";
const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export type SessionChangeKind = "start" | "switch";
export type SessionChangeSignal = { kind: SessionChangeKind | "unknown" };

type Message = { type: "changed"; from: string; kind?: SessionChangeKind };

export function announceSessionChange(kind: SessionChangeKind) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage({ type: "changed", from: tabId, kind } satisfies Message);
  channel.close();
}

/**
 * 세션 변경 신호를 받는다. 같은 탭의 다른 BroadcastChannel도 신호를 받으므로, 이 탭이 보낸 신호까지 받는 것이 기본이다.
 * `ignoreOwn: true`면 이 탭이 보낸 신호는 건너뛴다(공통 세션은 보낸 쪽이 이미 최신이라 다시 묻지 않는다).
 * 인자를 받지 않는 기존 listener도 그대로 쓸 수 있다.
 */
export function onSessionChange(
  listener: (signal: SessionChangeSignal) => void,
  options: { ignoreOwn?: boolean } = {},
) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(channelName);
  channel.onmessage = (event: MessageEvent) => {
    const data: unknown = event.data;
    // 이전 형식("changed")도 받는다.
    const message: Partial<Message> | null = data === "changed" ? { type: "changed", from: "" } : (data as Partial<Message> | null);
    if (message?.type !== "changed") return;
    if (options.ignoreOwn && message.from === tabId) return;
    listener({ kind: message.kind === "start" || message.kind === "switch" ? message.kind : "unknown" });
  };
  return () => channel.close();
}
