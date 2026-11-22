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

type SelfTest = { library: string; samples: string[]; only?: string | null };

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
      setError(`Couldn't create the folder. ${e}`);
    }
  }

  async function pickFolder() {
    const picked = await open({ directory: true, defaultPath, title: "Choose a library folder" });
    await choose(typeof picked === "string" ? picked : null);
  }

  if (loading) return null;

  if (!library) {
    return (
      <main className="setup">
        <h1>Loopnote</h1>
        <p>Pick a folder for your references. Videos, working files and notes are all stored there.</p>
        <div className="actions">
          <button className="primary" onClick={() => choose(defaultPath)}>
            Create at {defaultPath}
          </button>
          <button onClick={pickFolder}>Choose another folder</button>
        </div>
        {error && <p className="error">{error}</p>}
      </main>
    );
  }

  return <Workspace library={library} selftest={selftest} />;
}
