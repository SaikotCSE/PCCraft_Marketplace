// Stepper — horizontal progress indicator.
//
//   steps        [{ title, subtitle? }]
//   currentStep  counted from 1; past the last one means all done
//
// Every step gets the same width, with the circles on one line. On phones
// there is no room for the labels, so the current step is named underneath.
import { Check } from 'lucide-react';
import { cn } from '@/utils/cn';

export default function Stepper({ steps, currentStep }) {
  const shown = Math.min(Math.max(currentStep, 1), steps.length);

  return (
    <nav aria-label="Progress" className="w-full">
      <ol className="flex items-start">
        {steps.map((step, idx) => {
          const stepNum = idx + 1;
          const isCompleted = stepNum < currentStep;
          const isActive = stepNum === currentStep;
          return (
            <li
              key={step.title}
              aria-current={isActive ? 'step' : undefined}
              className="relative flex min-w-0 flex-1 flex-col items-center px-1"
            >
              {idx > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute right-[calc(50%+1.5rem)] top-[17px] h-0.5 w-[calc(100%-3rem)] transition-colors',
                    stepNum <= currentStep ? 'bg-success' : 'bg-surface-300',
                  )}
                />
              )}
              <span
                className={cn(
                  'grid h-9 w-9 place-items-center rounded-full border-2 text-sm font-semibold transition-colors',
                  isCompleted && 'border-success bg-success text-primary-900',
                  isActive && 'border-accent-500 bg-accent-500 text-white',
                  !isCompleted && !isActive && 'border-surface-300 bg-surface-100 text-text-secondary',
                )}
              >
                {isCompleted ? <Check className="h-4 w-4" aria-hidden="true" /> : stepNum}
              </span>
              <span className="mt-2 hidden text-center sm:block">
                <span
                  className={cn(
                    'block text-xs font-medium',
                    isActive ? 'text-text-primary' : 'text-text-secondary',
                  )}
                >
                  {step.title}
                </span>
                {step.subtitle && (
                  <span className="mt-0.5 block text-[10px] uppercase tracking-wider text-text-secondary">
                    {step.subtitle}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-center text-sm sm:hidden">
        <span className="font-medium text-text-primary">{steps[shown - 1].title}</span>
        <span className="text-text-secondary">
          {' '}
          · step {shown} of {steps.length}
        </span>
      </p>
    </nav>
  );
}
