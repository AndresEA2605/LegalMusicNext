"use client";

type GuidedProgressProps = {
  steps: string[];
  currentStep: number;
  onSelectStep: (step: number) => void;
  allowFutureSteps?: boolean;
};

export function GuidedProgress({ steps, currentStep, onSelectStep, allowFutureSteps = false }: GuidedProgressProps) {
  return <nav className="wizard-progress" aria-label={`Pasos del formulario: ${currentStep + 1} de ${steps.length}`}>
    {steps.map((title, index) => <button
      key={title}
      type="button"
      className={`wizard-step ${currentStep === index ? "wizard-step-active" : ""} ${currentStep > index ? "wizard-step-done" : ""}`}
      aria-current={currentStep === index ? "step" : undefined}
      aria-label={`${title}, paso ${index + 1} de ${steps.length}${index !== currentStep && (allowFutureSteps || index < currentStep) ? ", ir a este paso" : index === currentStep ? ", actual" : ""}`}
      onClick={() => (allowFutureSteps || index < currentStep) && onSelectStep(index)}
      disabled={index >= currentStep && !allowFutureSteps}
    >
      <span aria-hidden="true">{index + 1}</span>{title}
    </button>)}
  </nav>;
}
