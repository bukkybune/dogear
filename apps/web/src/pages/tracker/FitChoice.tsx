import { useId } from "react";
import { FIT_ANSWERS, type FitAnswer } from "@dogear/shared";
import { FIT_LABELS } from "../../lib/labels";

// The user's own answers about a job ("Open to OPT or STEM OPT?", "Visa
// sponsorship?"), used in the drawer and in Add job. Never a fact about a company.
export const FIT_HELP = "From the posting or the recruiter. Leave Unknown if you're not sure.";

// Yes / No / Unknown as 44px chips (radios, so arrow keys move between them).
export function FitChoice({ legend, value, onChange }: { legend: string; value: FitAnswer; onChange: (answer: FitAnswer) => void }) {
  const name = useId();
  return (
    <fieldset className="choice-group">
      <legend className="field-label">{legend}</legend>
      <div className="touch-chips">
        {FIT_ANSWERS.map((answer) => (
          <label key={answer} className="choice-chip">
            <input type="radio" name={name} value={answer} checked={value === answer} onChange={() => onChange(answer)} />
            {FIT_LABELS[answer]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
