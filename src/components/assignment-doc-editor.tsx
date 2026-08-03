// Compatibility wrapper around the shared scene-aware editor
// (src/components/editor/assignment-editor.tsx). The review-feedback scene
// keeps the restricted text toolbar and never opens media nodes; publisher
// and learner-submission scenes use the same core with media enabled.
import {
  AssignmentEditor,
  editorDocHasText,
  emptyDoc,
  sanitizeEditorDoc,
  type AssignmentEditorMediaContext,
} from '@/components/editor/assignment-editor';

export type { AssignmentEditorMediaContext };

export function emptyAssignmentDoc() {
  return emptyDoc();
}

export function sanitizeAssignmentDoc(
  input: unknown,
  options?: { allowStrike?: boolean }
) {
  return sanitizeEditorDoc(input, options);
}

export function assignmentDocHasText(input: unknown): boolean {
  return editorDocHasText(input);
}

export function AssignmentDocEditor({
  value,
  onChange,
  placeholder,
  disabled = false,
  allowStrike = true,
  className,
}: {
  /** Restricted Tiptap JSON doc in; null/undefined starts empty. */
  value: unknown;
  /** Sanitized doc out on every edit. */
  onChange: (doc: Record<string, unknown>) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Review feedback docs disallow strikethrough. */
  allowStrike?: boolean;
  className?: string;
}) {
  return (
    <AssignmentEditor
      scene="review-feedback"
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      disabled={disabled}
      allowStrike={allowStrike}
      className={className}
    />
  );
}
