import { useEffect, useState } from "react";
import { api, type Lookup } from "./api";

/** 켜 둔 분류와 조치. 못 읽으면 빈 채로 두고 failed로 알린다 (알릴지는 화면이 정한다) */
export function useLookups() {
  const [cats, setCats] = useState<Lookup[]>([]);
  const [acts, setActs] = useState<Lookup[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([api.lookupList("category"), api.lookupList("action")])
      .then(([c, a]) => {
        setCats(c);
        setActs(a);
      })
      .catch(() => setFailed(true));
  }, []);

  return { cats, setCats, acts, setActs, failed };
}
