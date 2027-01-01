import { IDLE, type ActionState } from '@/app/studio/action-state';

export type FormAction<T extends ActionState = ActionState> = (previous: ActionState, form: FormData) => Promise<T>;

/** Calls a form's action from a button, with these fields. */
export function send<T extends ActionState>(action: FormAction<T>, fields: Readonly<Record<string, string>>): Promise<T> {
  const form = new FormData();
  Object.entries(fields).forEach(([name, value]) => form.set(name, value));
  return action(IDLE, form);
}
