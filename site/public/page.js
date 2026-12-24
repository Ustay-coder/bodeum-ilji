// 자바스크립트가 꺼져 있어도 신청은 된다. 여기서는 잘못 적은 칸 알림, 두 번 보내기 막기, 계좌 복사만 돕는다.
// 각 함수는 다룰 요소와 브라우저 기능을 인자로 받고, 실제 화면과 잇는 일은 맨 아래에서만 한다.

/** 띄어 쓴 id 목록에 오류 문구의 id를 넣거나 뺀다 */
function withErrorId(describedBy, errorId, isShown) {
  const others = describedBy.split(" ").filter((id) => id && id !== errorId);
  return (isShown ? [...others, errorId] : others).join(" ");
}

/** 화면의 빨간 표시(:user-invalid)와 화면 낭독기가 읽는 상태를 맞춘다 */
function syncError(field, findById) {
  const errorId = field.dataset?.error;
  if (!errorId) return;
  const isInvalid = field.matches(":user-invalid");
  field.setAttribute("aria-invalid", String(isInvalid));
  const describedBy = withErrorId(field.getAttribute("aria-describedby") ?? "", errorId, isInvalid);
  if (describedBy) field.setAttribute("aria-describedby", describedBy);
  else field.removeAttribute("aria-describedby");
  findById(errorId).classList.toggle("shown", isInvalid);
}

function showErrorsAsTyped(form, findById) {
  const { school, plan } = form.elements;
  const requireSchool = () => { school.required = plan.value === "school"; };
  const sync = (event) => syncError(event.target, findById);

  requireSchool();
  form.addEventListener("change", (event) => { requireSchool(); sync(event); });
  form.addEventListener("input", sync);
  // blur와 invalid는 위로 올라오지 않아 내려가는 단계에서 듣는다
  form.addEventListener("blur", sync, true);
  form.addEventListener("invalid", sync, true);
  // 서버가 돌려보낸 신청서면 처음 잘못된 칸으로 간다
  form.querySelector('[aria-invalid="true"]')?.focus();
}

function preventDoubleSubmit(form, page) {
  const submit = form.querySelector('button[type="submit"]');
  form.addEventListener("submit", () => { submit.disabled = true; });
  // 뒤로 가기로 돌아오면 다시 보낼 수 있게 한다
  page.addEventListener("pageshow", () => { submit.disabled = false; });
}

async function copyText(text, clipboard) {
  try {
    await clipboard.writeText(text);
    return "계좌번호를 복사했어요.";
  } catch {
    // 브라우저가 복사를 막은 경우. 번호는 화면에 있으니 직접 고르면 된다
    return "복사하지 못했어요. 번호를 직접 골라 복사해 주세요.";
  }
}

function enableCopy(button, { source, status, clipboard }) {
  button.hidden = false;
  button.addEventListener("click", async () => {
    status.textContent = await copyText(source.textContent, clipboard);
  });
}

const byId = (id) => document.getElementById(id);

const orderForm = document.querySelector('form[action="/orders"]');
if (orderForm) {
  showErrorsAsTyped(orderForm, byId);
  preventDoubleSubmit(orderForm, window);
}

// 복사 기능이 없는 브라우저에서는 버튼을 숨긴 채로 둔다
const copyButton = document.querySelector("[data-copy]");
if (copyButton && navigator.clipboard) {
  enableCopy(copyButton, {
    source: byId(copyButton.dataset.copy),
    status: byId("copied"),
    clipboard: navigator.clipboard,
  });
}
