import { render, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { expect, it } from "vitest";
import { Page, useHeadline } from "./Page";

function Found({ answer }: { answer: Promise<string> }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => void answer.then(setText), [answer]);
  useHeadline(text && `${text}의 문장`);
  return <p>{text ?? "찾는 중"}</p>;
}

it("큰 문장은 본문과 같은 순간에 바뀐다", async () => {
  const seen: (string | null)[] = [];
  const { container } = render(
    <Page title="합성 화면">
      <Found answer={Promise.resolve("합성 본문")} />
    </Page>,
  );
  new MutationObserver(() => seen.push(container.textContent)).observe(container, { subtree: true, childList: true, characterData: true });
  expect(container.textContent).toBe("합성 화면찾는 중");
  await waitFor(() => expect(seen).toContain("합성 화면합성 본문의 문장합성 본문"));
  expect(seen[0]).toBe("합성 화면합성 본문의 문장합성 본문");
});
