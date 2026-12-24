// 자바스크립트가 꺼져 있어도 신청은 된다. 여기서는 잘못 적은 칸 알림, 두 번 보내기 막기, 계좌 복사만 돕는다.

const form = document.querySelector('form[action="/orders"]');

if (form) {
  const school = form.elements.school;
  const syncSchool = () => { school.required = form.elements.plan.value === "school"; };
  syncSchool();

  /** 화면의 빨간 표시(:user-invalid)와 화면 낭독기가 읽는 상태를 맞춘다 */
  const sync = (field) => {
    const errorId = field.dataset?.error;
    if (!errorId) return;
    const invalid = field.matches(":user-invalid");
    field.setAttribute("aria-invalid", String(invalid));
    const ids = (field.getAttribute("aria-describedby") ?? "").split(" ").filter((id) => id && id !== errorId);
    if (invalid) ids.push(errorId);
    if (ids.length) field.setAttribute("aria-describedby", ids.join(" "));
    else field.removeAttribute("aria-describedby");
    document.getElementById(errorId).classList.toggle("shown", invalid);
  };

  form.addEventListener("change", (event) => { syncSchool(); sync(event.target); });
  form.addEventListener("input", (event) => sync(event.target));
  form.addEventListener("blur", (event) => sync(event.target), true);
  form.addEventListener("invalid", (event) => sync(event.target), true);

  const submit = form.querySelector('button[type="submit"]');
  form.addEventListener("submit", () => { submit.disabled = true; });
  // 뒤로 가기로 돌아오면 다시 보낼 수 있게 한다
  addEventListener("pageshow", () => { submit.disabled = false; });

  form.querySelector('[aria-invalid="true"]')?.focus();
}

for (const button of document.querySelectorAll("[data-copy]")) {
  if (!navigator.clipboard) break;
  button.hidden = false;
  button.addEventListener("click", async () => {
    const status = document.getElementById("copied");
    try {
      await navigator.clipboard.writeText(document.getElementById(button.dataset.copy).textContent);
      status.textContent = "계좌번호를 복사했어요.";
    } catch {
      status.textContent = "복사하지 못했어요. 번호를 직접 골라 복사해 주세요.";
    }
  });
}
