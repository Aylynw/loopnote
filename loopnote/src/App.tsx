import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  defaultLibraryPath,
  getLibrary,
  selftestConfig,
  setLibrary,
} from "./library";
import { Workspace } from "./Workspace";
import "./styles.css";

type SelfTest = { library: string; samples: string[] };

export default function App() {
  const [library, setLib] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [defaultPath, setDefaultPath] = useState("~/Loopnote");
  const [error, setError] = useState<string | null>(null);
  const [selftest, setSelftest] = useState<SelfTest | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const st = await selftestConfig();
        if (st) {
          setSelftest(st);
          setLib(await setLibrary(st.library));
        } else {
          setLib(await getLibrary());
        }
        setDefaultPath(await defaultLibraryPath());
      } catch (e) {
        setError(String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function choose(path: string | null) {
    if (!path) return;
    setError(null);
    try {
      setLib(await setLibrary(path));
    } catch (e) {
      setError(`폴더를 만들지 못했어요. ${e}`);
    }
  }

  async function pickFolder() {
    const picked = await open({ directory: true, defaultPath, title: "라이브러리 폴더 고르기" });
    await choose(typeof picked === "string" ? picked : null);
  }

  if (loading) return null;

  if (!library) {
    return (
      <main className="setup">
        <h1>Loopnote</h1>
        <p>레퍼런스를 모아둘 폴더를 정해 주세요. 영상, 작업 파일, 메모가 모두 이 폴더에 저장돼요.</p>
        <div className="actions">
          <button className="primary" onClick={() => choose(defaultPath)}>
            {defaultPath}에 만들기
          </button>
          <button onClick={pickFolder}>다른 폴더 고르기</button>
        </div>
        {error && <p className="error">{error}</p>}
      </main>
    );
  }

  return <Workspace library={library} selftest={selftest} />;
}
