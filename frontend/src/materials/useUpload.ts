import { useRef, useState } from "react";
import { useAction } from "../session/useAction";
import type { Reading } from "./materialsApi";

/** 고른 파일을 기억에 옮긴다. 미리 본 뒤에 원본이 바뀌어도 본 그대로 올린다. */
async function copyOf(file: File) {
  try {
    return new File([await file.arrayBuffer()], file.name);
  } catch {
    throw new Error("고른 파일을 열지 못했습니다. 그사이 파일이 바뀌었을 수 있으니 다시 골라 주세요.");
  }
}

/** 표 파일을 골라 미리 보고 저장하는 차례. 미리 본 뒤에 값(text)을 바꾸면 다시 미리 봐야 저장할 수 있다. */
export function useUpload<Text, Found extends Reading>(first: Text, send: (file: File, text: Text, save: boolean) => Promise<Found>) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(first);
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<{ file: File; text: Text; found: Found } | null>(null);
  const { working, error, run, clear } = useAction();

  const forget = () => {
    setFile(null);
    if (input.current) input.current.value = ""; // 고쳐 저장한 같은 이름의 파일을 다시 고를 수 있게 비운다
  };
  return {
    input,
    text,
    file,
    read,
    working,
    error,
    choose(next: File | null) {
      setFile(next);
      setRead(null);
      clear();
    },
    change(next: Partial<Text>) {
      setText({ ...text, ...next });
      if (read?.found.problemCount === 0) setRead(null); // 고칠 곳을 적은 목록은 다시 읽을 때까지 둔다
    },
    /** 고른 파일을 읽어 결과만 본다. 예시로 해 볼 때는 파일과 값을 넘긴다. */
    preview(load: () => Promise<File> = () => copyOf(file!), chosen: Text = text) {
      run(
        async () => {
          const copy = await load();
          return { file: copy, text: chosen, found: await send(copy, chosen, false) };
        },
        (value) => {
          setText(chosen);
          setRead(value);
          if (value.found.problemCount > 0) forget();
          else setFile(value.file);
        },
      );
    },
    save(done: (found: Found) => void) {
      run(
        () => send(read!.file, read!.text, true),
        (found) => {
          forget();
          setRead(found.saved ? null : { ...read!, found });
          if (found.saved) done(found);
        },
      );
    },
  };
}
