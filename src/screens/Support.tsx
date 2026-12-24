import { useEffect, useState } from "react";
import { api, type OpenError, type SupportInfo } from "../api";

/**
 * 도움말과 문의 (유료화 계획 1단계). 설정 › 도움말과 문의, 그리고 기록이 안 열릴 때 화면에서 같은 연락처를 쓴다.
 * 앱이 보내는 것은 없다. 누르면 PC의 메일 앱이나 브라우저가 열린다.
 */

const FAQ: [string, string][] = [
  [
    "기록은 어디에 저장되나요?",
    "이 PC 안에만 암호화해서 저장해요. 학생 정보와 상담 기록은 인터넷으로 보내지 않아요. 앱이 스스로 연결하는 것은 새 버전 확인과 설치 파일 받기뿐이에요.",
  ],
  [
    "PC를 바꾸면 어떻게 옮기나요?",
    "설정 › 자료 백업 아래의 ‘새 PC로 옮기기’를 차례대로 따라 하면 돼요. USB에 백업하고, 새 PC에 보듬일지를 설치한 뒤, 처음 화면 아래의 ‘복원하기’에서 그 파일을 골라요.",
  ],
  [
    "백업은 얼마나 자주 해야 하나요?",
    "PC가 고장 나면 마지막 백업까지만 되살릴 수 있어요. 설정 › 자료 백업에서 자동 백업을 켜 두면 외장하드나 USB에 정한 날마다 저절로 저장해요. 직접 한다면 일주일에 한 번을 권해요.",
  ],
  ["지운 기록을 되살릴 수 있나요?", "30일 안에는 설정 › 휴지통에서 되살릴 수 있어요. 30일이 지나면 완전히 지워져요."],
  [
    "새 학년도 명부는 어떻게 넣나요?",
    "학생 명부에서 새 반 편성 엑셀을 가져오면 돼요. 작년 학생과 이어지면 지난 학년도 기록도 함께 볼 수 있어요.",
  ],
];

/** 이메일·카카오톡 채널. 복사하는 내용에는 버전과 오류 코드만 넣는다 */
export function SupportContacts(props: { version: string; error?: OpenError }) {
  const [info, setInfo] = useState<SupportInfo | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    api.supportInfo().then(setInfo).catch(() => setMsg("연락처를 불러오지 못했어요."));
  }, []);
  const open = (to: "email" | "kakao") => {
    setMsg(null);
    api.supportOpen(to).catch(() => setMsg("열지 못했어요. 이메일 주소를 복사해서 보내 주세요."));
  };
  const copy = (text: string, done: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => setMsg(done))
      .catch(() => setMsg("복사하지 못했어요. 화면의 글자를 보고 적어 주세요."));

  const about = `보듬일지 ${props.version}${props.error ? ` · 오류 코드 ${props.error}` : ""}`;
  return (
    <div className="support">
      <div className="day2">
        {info?.kakao && (
          <div className="setrow static">
            <span className="sm2">
              <span className="t">카카오톡 채널</span>
              <span className="s">브라우저에서 채널이 열려요</span>
            </span>
            <button type="button" className="lnk" onClick={() => open("kakao")}>
              채널 열기
            </button>
          </div>
        )}
        {info && (
          <div className="setrow static">
            <span className="sm2">
              <span className="t">이메일</span>
              <span className="s mail">{info.email}</span>
            </span>
            <button type="button" className="lnk" onClick={() => copy(info.email, "이메일 주소를 복사했어요.")}>
              주소 복사
            </button>
            <button type="button" className="lnk" onClick={() => open("email")}>
              메일 쓰기
            </button>
          </div>
        )}
        <div className="setrow static">
          <span className="sm2">
            <span className="t">앱 정보</span>
            <span className="s">{about}</span>
          </span>
          <button type="button" className="lnk" onClick={() => copy(about, "앱 정보를 복사했어요. 문의할 때 붙여 넣어 주세요.")}>
            복사
          </button>
        </div>
      </div>
      <p className="muted small" role="status">
        {msg ?? "문의에 학생 이름이나 상담 내용은 적지 말아 주세요."}
      </p>
    </div>
  );
}

export function Help(props: { version: string }) {
  return (
    <>
      <div className="head2">
        <h1 className="h1">도움말과 문의</h1>
      </div>
      <section className="setgroup" aria-labelledby="help-faq">
        <h2 id="help-faq" className="sg">
          자주 묻는 질문
        </h2>
        <div className="day2">
          {FAQ.map(([q, a]) => (
            <details key={q} className="faq">
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="setgroup" aria-labelledby="help-ask">
        <h2 id="help-ask" className="sg">
          문의하기
        </h2>
        <SupportContacts version={props.version} />
      </section>
    </>
  );
}
