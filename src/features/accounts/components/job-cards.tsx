import { JOB_NAMES, JOB_SAYS, type Job } from './jobs';

/** What someone will do, one card a job, each in a sentence. Never a list of permissions (MT-118). */
export function JobCards({ jobs, value, onPick, legend = 'What will they do?' }: { readonly jobs: readonly Job[]; readonly value: Job | null; readonly onPick: (job: Job) => void; readonly legend?: string }) {
  return (
    <fieldset>
      <legend className="font-brand-mono text-[0.8rem]">{legend}</legend>
      <div className="mt-1.5 grid gap-2">
        {jobs.map((job) => (
          <label key={job} className="flex cursor-pointer gap-3 border border-night/30 p-3 has-checked:border-night has-checked:bg-mist has-checked:shadow-[inset_0_0_0_1px_var(--color-night)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-chilli">
            <input type="radio" name="job" value={job} checked={value === job} onChange={() => onPick(job)} className="mt-1 size-5 shrink-0 accent-night outline-none!" />
            <span>
              <span className="block font-bold">{JOB_NAMES[job]}</span>
              <span className="block text-[0.95rem] leading-snug text-night-soft">{JOB_SAYS[job]}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
