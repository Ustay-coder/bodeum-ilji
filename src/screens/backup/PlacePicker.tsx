import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type BackupPlace } from "../../api";
import { pickPath } from "../../pickPath";

const WARN = (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#B4541F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: 2 }}>
    <path d="M12 3 2 20h20L12 3z" />
    <path d="M12 10v4M12 17.5v.01" />
  </svg>
);

const BYTES_PER_GB = 1e9;
const BYTES_PER_MB = 1e6;
function freeSpaceText(bytes: number | null) {
  if (bytes === null) return "";
  if (bytes >= BYTES_PER_GB) return `남은 공간 ${(bytes / BYTES_PER_GB).toFixed(1)}GB`;
  return `남은 공간 ${Math.max(1, Math.round(bytes / BYTES_PER_MB))}MB`;
}

/** 꽂힌 USB나 외장 디스크. PC가 고장 나도 남는 곳 */
const isRecommended = (place: BackupPlace) => place.removable && !place.same_disk;

/** 저장할 곳 목록과 고른 곳. 직접 백업과 자동 백업 켜기가 함께 쓴다 */
export function usePlaces() {
  const [places, setPlaces] = useState<BackupPlace[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .backupPlaces()
      .then((found) => {
        setPlaces(found);
        // 꽂힌 USB·외장 디스크가 있으면 그것, 없으면 첫 곳
        setSelected(Math.max(0, found.findIndex(isRecommended)));
      })
      // 목록을 못 읽어도 폴더를 직접 고를 수 있다
      .catch(() => setPlaces([]));
  }, []);

  async function pickFolder() {
    const dir = await pickPath(() => open({ directory: true, multiple: false, title: "백업 파일을 저장할 폴더" }), setError);
    if (!dir) return;
    try {
      const picked = await api.backupPlaceOf(dir);
      const others = (places ?? []).filter((p) => p.dir !== picked.dir);
      setPlaces([...others, picked]);
      setSelected(others.length);
      setError(null);
    } catch {
      setError("이 폴더에는 저장할 수 없어요. 다른 곳을 골라 주세요.");
    }
  }

  return { places, selected, select: setSelected, place: places?.[selected], pickFolder, error };
}

export function PlacePicker({ picker }: { picker: ReturnType<typeof usePlaces> }) {
  const { places, selected, select, place, pickFolder, error } = picker;
  return (
    <>
      <span className="sl">어디에 저장할까요?</span>
      <div role="radiogroup" aria-label="저장할 곳" className="locs">
        {places?.map((p, i) => (
          <button key={p.dir} type="button" role="radio" aria-checked={i === selected} className="loc" onClick={() => select(i)}>
            <span className="rd" aria-hidden="true" />
            <span className="lt">
              <span className="n">
                {p.name}
                {isRecommended(p) && <span className="tag">권장</span>}
              </span>
              <span className="s">{p.same_disk ? "상담 기록과 같은 디스크" : freeSpaceText(p.free)}</span>
            </span>
          </button>
        ))}
        {places?.length === 0 && <p className="muted small">USB나 외장하드를 꽂거나, 아래에서 폴더를 골라 주세요.</p>}
        <button type="button" className="lnk plainl" onClick={() => void pickFolder()}>
          다른 곳 고르기…
        </button>
      </div>
      {place?.same_disk && (
        <div role="alert" className="bkwarn">
          {WARN}
          <span>상담 기록과 같은 디스크예요. PC가 고장 나면 백업도 함께 잃을 수 있어요. 되도록 외장하드나 USB에 저장해 주세요.</span>
        </div>
      )}
      {error && (
        <p className="err2" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
