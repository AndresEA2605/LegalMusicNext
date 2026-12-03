"use client";

type GuidedProgressProps = {
  steps: string[];
  currentStep: number;
  onSelectStep: (step: number) => void;
};

export function GuidedProgress({ steps, currentStep, onSelectStep }: GuidedProgressProps) {
  return <nav className="wizard-progress" aria-label={`Pasos del formulario: ${currentStep + 1} de ${steps.length}`}>
    {steps.map((title, index) => <button
      key={title}
      type="button"
      className={`wizard-step ${currentStep === index ? "wizard-step-active" : ""} ${currentStep > index ? "wizard-step-done" : ""}`}
      aria-current={currentStep === index ? "step" : undefined}
      aria-label={`${title}, paso ${index + 1} de ${steps.length}${index < currentStep ? ", volver a este paso" : index === currentStep ? ", actual" : ""}`}
      onClick={() => index < currentStep && onSelectStep(index)}
      disabled={index >= currentStep}
    >
      <span aria-hidden="true">{index + 1}</span>{title}
    </button>)}
  </nav>;
}
