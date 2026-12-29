/** Line drawings in the site's ink: a takeaway bag seen from the front, a table seen in plan. They trace once. */

export function BagDrawing() {
  return (
    <svg viewBox="0 0 120 120" className="od-drawing" aria-hidden="true" focusable="false">
      <path pathLength={1} d="M28 42h64l5 68H23z" />
      <path pathLength={1} d="M28 42l6.4-7 6.4 7 6.4-7 6.4 7 6.4-7 6.4 7 6.4-7 6.4 7 6.4-7 6.4 7" />
      <path pathLength={1} d="M46 60V26a14 14 0 0 1 28 0v34" />
      <path pathLength={1} d="M48 72h24v26H48z" />
      <path pathLength={1} className="od-drawing-accent" d="M53 79h14M53 85h14M53 91h8" />
    </svg>
  );
}

export function TableDrawing() {
  return (
    <svg viewBox="0 0 120 120" className="od-drawing" aria-hidden="true" focusable="false">
      <circle pathLength={1} cx="60" cy="60" r="30" />
      <path pathLength={1} d="M46 22v-8h28v8M46 98v8h28v-8M22 46h-8v28h8M98 46h8v28h-8" />
      <path pathLength={1} d="M44 22h32M44 98h32M22 44v32M98 44v32" />
      <circle pathLength={1} cx="60" cy="60" r="15" />
      <circle pathLength={1} className="od-drawing-accent" cx="60" cy="60" r="8" />
    </svg>
  );
}
