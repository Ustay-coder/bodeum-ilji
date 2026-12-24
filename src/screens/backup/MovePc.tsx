/** 새 PC로 옮기는 순서. 첫 단계에서 바로 백업할 수 있다 */
export function MovePc({ onBackup }: { onBackup: () => void }) {
  return (
    <section className="setgroup">
      <h2 className="sg">새 PC로 옮기기</h2>
      <div className="day2">
        <ol className="moves">
          <li>
            <span className="t">이 PC에서 USB나 외장하드에 백업해요</span>
            <button type="button" className="lnk" onClick={onBackup}>
              USB에 백업하기
            </button>
          </li>
          <li>
            <span className="t">새 PC에 보듬일지를 설치해요</span>
          </li>
          <li>
            <span className="t">새 PC의 처음 화면 아래 ‘복원하기’에서 백업 파일을 골라요</span>
          </li>
          <li>
            <span className="t">상담 기록과 학생 수가 맞는지 보고, 자동 백업을 다시 켜요</span>
          </li>
        </ol>
      </div>
    </section>
  );
}
