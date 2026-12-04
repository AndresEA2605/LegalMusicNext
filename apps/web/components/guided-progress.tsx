"use client";

type GuidedProgressProps = {
  steps: string[];
  currentStep: number;
  onSelectStep: (step: number) => void;
  allowFutureSteps?: boolean;
  descriptions?: string[];
};

export function GuidedProgress({
  steps,
  currentStep,
  onSelectStep,
  allowFutureSteps = false,
  descriptions,
}: GuidedProgressProps) {
  const safeStep = Math.max(0, Math.min(currentStep, steps.length - 1));
  const progressPercent = Math.round(((safeStep + 1) / Math.max(1, steps.length)) * 100);
  const currentDescription = descriptions?.[safeStep];

  return (
    <div className="wizard-progress-wrap">
      <div className="wizard-progress-meta">
        <span>Paso <b>{safeStep + 1}</b> de {steps.length}: <strong>{steps[safeStep]}</strong></span>
        <span>{progressPercent}% completado</span>
      </div>
      <div
        className="wizard-progress-bar"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={safeStep + 1}
        aria-valuetext={`Paso ${safeStep + 1} de ${steps.length}: ${steps[safeStep]}`}
      >
        <span style={{ width: `${progressPercent}%` }} />
      </div>
      {currentDescription && <p className="wizard-progress-hint">{currentDescription}</p>}
      <nav className="wizard-progress" aria-label={`Pasos del formulario: ${safeStep + 1} de ${steps.length}`}>
        {steps.map((title, index) => {
          const isDone = safeStep > index;
          const isActive = safeStep === index;
          const canNavigate = allowFutureSteps || isDone;
          return (
            <button
              key={title}
              type="button"
              className={`wizard-step ${isActive ? "wizard-step-active" : ""} ${isDone ? "wizard-step-done" : ""}`}
              aria-current={isActive ? "step" : undefined}
              aria-label={`${title}, paso ${index + 1} de ${steps.length}${isActive ? ", paso actual" : canNavigate ? ", volver a este paso" : ", pendiente"}`}
              onClick={() => canNavigate && onSelectStep(index)}
              disabled={!canNavigate && !isActive}
            >
              <span aria-hidden="true">{isDone ? "✓" : index + 1}</span>
              <b>{title}</b>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
