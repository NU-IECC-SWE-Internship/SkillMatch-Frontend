import { useState } from "react";
import type { CSSProperties } from "react";
import { useNavigate } from "react-router-dom";

import AboutMeStep from "../components/onboarding/AboutMeStep";
import SkillsStep from "../components/onboarding/SkillsStep";
import AvailabilityStep from "../components/onboarding/AvailabilityStep";
import { completeOnboarding } from "../api/profileApi";
import { handleCursorGlow } from "../lib/cursorGlow";

import "./Onboarding.css";

export default function Onboarding() {
  const [step, setStep] = useState(1);
  const [bio, setBio] = useState("");
  const [teachSkills, setTeachSkills] = useState<string[]>([]);
  const [learnSkills, setLearnSkills] = useState<string[]>([]);
  const [maxDuration, setMaxDuration] = useState(120);
  const [day, setDay] = useState("monday");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const navigate = useNavigate();

  const steps = [
    "About Me",
    "Teach",
    "Learn",
    "Availability",
  ];

  function nextStep() {
    setStep(step + 1);
  }

  function prevStep() {
    setStep((current) => Math.max(1, current - 1));
  }

  async function finishOnboarding() {
    await completeOnboarding();
    navigate("/dashboard");
  }

  return (
    <main className="onboarding-page fx-backdrop" onPointerMove={handleCursorGlow}>
      <div className="onboarding-wrapper">

        <div className="onboarding-header fx-rise">
          <h1 className="onboarding-logo">SkillMatch</h1>
          <p>Let&apos;s build your profile</p>
        </div>

        <div
          className="progress-steps fx-rise fx-d1"
          style={
            {
              "--progress": `${((step - 1) / (steps.length - 1)) * 80}%`,
            } as CSSProperties
          }
        >
          {steps.map((name, index) => {
            const number = index + 1;

            return (
              <div
                key={name}
                className={`progress-step ${
                  step === number ? "active" : ""
                } ${
                  step > number ? "completed" : ""
                }`}
              >
                <div className="progress-circle">
                  {step > number ? "✓" : number}
                </div>

                <span>{name}</span>
              </div>
            );
          })}
        </div>

        <section
          key={step}
          className="onboarding-card fx-pop fx-theme-violet"
        >
          <p className="step-label">
            STEP {step} OF 4
          </p>

          {step === 1 && (
            <AboutMeStep
              bio={bio}
              onBioChange={setBio}
              onNext={nextStep}
            />
          )}

          {step === 2 && (
            <SkillsStep
              type="teach"
              selectedSkills={teachSkills}
              onSelectedSkillsChange={setTeachSkills}
              onBack={prevStep}
              onNext={nextStep}
            />
          )}

          {step === 3 && (
            <SkillsStep
              type="learn"
              selectedSkills={learnSkills}
              onSelectedSkillsChange={setLearnSkills}
              onBack={prevStep}
              onNext={nextStep}
            />
          )}

          {step === 4 && (
            <AvailabilityStep
              maxDuration={maxDuration}
              day={day}
              startTime={startTime}
              endTime={endTime}
              onMaxDurationChange={setMaxDuration}
              onDayChange={setDay}
              onStartTimeChange={setStartTime}
              onEndTimeChange={setEndTime}
              onBack={prevStep}
              onFinish={finishOnboarding}
            />
          )}
        </section>

      </div>
    </main>
  );
}