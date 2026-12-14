/**
 * A real question and its answer, shown as they read in a chat (CIV-5712, Ryan 2026-12-14: "If we want to say that, then
 * we should show it"): the question on the right, the answer below it on the left, word for word, never narrated.
 */
export default function ChatExchange({ question, answer }: { question: string; answer: string }) {
  return (
    <div className="mt-4 flex flex-col gap-2 text-sm leading-6">
      <p className="ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm border border-[var(--border-primary)] bg-[var(--bg-panel)] px-3 py-2 text-[var(--text-primary)]">{question}</p>
      <p className="mr-auto w-fit max-w-[92%] rounded-xl rounded-bl-sm border border-[var(--border-primary)] bg-[var(--bg-app)] px-3 py-2 text-[var(--text-primary)]">{answer}</p>
    </div>
  );
}
