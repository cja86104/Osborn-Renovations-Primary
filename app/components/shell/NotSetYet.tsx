export function NotSetYet({ label }: { label: string }) {
  return (
    <span className="text-ink-muted italic">
      Not set yet<span className="sr-only">: {label}</span>
    </span>
  );
}
