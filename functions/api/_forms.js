/* A form that collects a person's details has to end somewhere the visitor can complete.
   The system prompt says so, and a shipped site still thanked the visitor for a message it threw
   away, so the rule is checked here in code on the files the model returns. */
export const HANDOFF=/mailto:|wa\.me|api\.whatsapp\.com/i;
export function formsWithoutHandoff(files){
  return (files||[])
    .filter(f=>/\.html$/i.test(String(f.path||"")))
    .filter(f=>/<form\b/i.test(String(f.content||"")))
    .filter(f=>!HANDOFF.test(String(f.content||"")))
    .map(f=>String(f.path));
}
