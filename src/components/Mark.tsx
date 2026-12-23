/** 찾은 말 연보라 표시 */
export function Mark(props: { text: string; word: string }) {
  const { text, word } = props;
  const i = word ? text.indexOf(word) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{word}</mark>
      {text.slice(i + word.length)}
    </>
  );
}
