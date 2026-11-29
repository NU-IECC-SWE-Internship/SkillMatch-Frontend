import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import {
  getSkills,
  getMySkills,
  createSkill,
  addUserSkill,
} from "../../api/profileApi";

import type { Skill } from "../../api/profileApi";

interface Props {
  type: "teach" | "learn";
  selectedSkills: string[];
  onSelectedSkillsChange: (skills: string[]) => void;
  onBack?: () => void;
  onNext: () => void;
}

const OTHER_SKILL_OPTION = "__other__";

export default function SkillsStep({
  type,
  selectedSkills,
  onSelectedSkillsChange,
  onBack,
  onNext,
}: Props) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [selectedSkillId, setSelectedSkillId] = useState("");
  const [otherSkill, setOtherSkill] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [skillsLoading, setSkillsLoading] = useState(true);

  useEffect(() => {
    async function loadSkills() {
      try {
        const data = await getSkills();

        setSkills(
          data.filter((skill) => skill.is_approved !== false)
        );
      } catch {
        setError("Could not load skills.");
      } finally {
        setSkillsLoading(false);
      }
    }

    loadSkills();
  }, []);

  function addExistingSkill(skillId: string) {
    if (!skillId || skillId === OTHER_SKILL_OPTION) {
      return;
    }

    const skill = skills.find(
      (item) => item.id === Number(skillId)
    );

    if (!skill) {
      return;
    }

    const alreadySelected = selectedSkills.some(
      (item) =>
        item.toLowerCase() === skill.name.toLowerCase()
    );

    if (alreadySelected) {
      setError("This skill is already selected.");
      return;
    }

    onSelectedSkillsChange([
      ...selectedSkills,
      skill.name,
    ]);

    setSelectedSkillId("");
    setError("");
  }

  function addOtherSkill() {
    const newSkill = otherSkill.trim();

    if (!newSkill) {
      return;
    }

    const alreadySelected = selectedSkills.some(
      (skill) =>
        skill.toLowerCase() === newSkill.toLowerCase()
    );

    if (alreadySelected) {
      setError("This skill is already selected.");
      return;
    }

    const existingSkill = skills.find(
      (skill) =>
        skill.name.toLowerCase() === newSkill.toLowerCase()
    );

    if (existingSkill) {
      setError(
        `"${existingSkill.name}" already exists. Please select it from the dropdown.`
      );
      return;
    }

    onSelectedSkillsChange([
      ...selectedSkills,
      newSkill,
    ]);

    setOtherSkill("");
    setError("");
  }

  function removeSkill(skillName: string) {
    onSelectedSkillsChange(
      selectedSkills.filter(
        (skill) => skill !== skillName
      )
    );
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (selectedSkills.length === 0) {
      setError("Please choose at least one skill.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const allSkills = await getSkills();
      const mySkills = await getMySkills();

      for (const skillName of selectedSkills) {
        let skill = allSkills.find(
          (item) =>
            item.name.toLowerCase() ===
            skillName.toLowerCase()
        );

        if (!skill) {
          skill = await createSkill(skillName);
        }

        const alreadyAdded = mySkills.some(
          (item) =>
            item.skill === skill.id &&
            item.skill_type === type
        );

        if (!alreadyAdded) {
          await addUserSkill(
            skill.id,
            type
          );
        }
      }

      onNext();
    } catch {
      setError("Could not save your skills.");
    } finally {
      setLoading(false);
    }
  }

  const availableSkills = skills.filter(
    (skill) =>
      !selectedSkills.some(
        (selected) =>
          selected.toLowerCase() ===
          skill.name.toLowerCase()
      )
  );

  const title =
    type === "teach"
      ? "What can you teach?"
      : "What do you want to learn?";

  const description =
    type === "teach"
      ? "Choose the skills you feel comfortable teaching."
      : "Choose the skills you would like to learn.";
  const isOtherSelected = selectedSkillId === OTHER_SKILL_OPTION;
  const stepThemeClass = type === "learn" ? "skills-step-learn" : "skills-step-teach";

  return (
    <div className={stepThemeClass}>
      <h1>{title}</h1>

      <p>{description}</p>

      {type === "teach" && (
        <aside className="skills-quiz-note" role="note">
          <strong>After signup:</strong> you’ll take short quizzes to verify
          the skills you teach before they show as verified on your profile.
        </aside>
      )}

      <form onSubmit={handleSubmit}>
        {selectedSkills.length > 0 && (
          <div className="skills-list">
            {selectedSkills.map((skill) => (
              <button
                key={skill}
                type="button"
                className={type === "learn" ? "skill-chip selected is-learn" : "skill-chip selected"}
                onClick={() =>
                  removeSkill(skill)
                }
              >
                ✓ {skill} ×
              </button>
            ))}
          </div>
        )}

        <div className="other-skill-row">
          <select
            value={selectedSkillId}
            onChange={(event) => {
              const value = event.target.value;

              if (value === OTHER_SKILL_OPTION) {
                setSelectedSkillId(value);
                return;
              }

              setOtherSkill("");
              addExistingSkill(value);
            }}
            disabled={skillsLoading}
          >
            <option value="">
              {skillsLoading
                ? "Loading skills..."
                : "Select a skill..."}
            </option>

            {availableSkills.map((skill) => (
              <option
                key={skill.id}
                value={skill.id}
              >
                {skill.name}
              </option>
            ))}
            <option value={OTHER_SKILL_OPTION}>Other (request new skill)</option>
          </select>
        </div>

        {isOtherSelected && (
          <div className="other-skill-row">
            <input
              type="text"
              value={otherSkill}
              onChange={(event) =>
                setOtherSkill(
                  event.target.value
                )
              }
              placeholder="Request a new skill"
            />

            <button
              type="button"
              className="add-skill-button"
              onClick={addOtherSkill}
              disabled={!otherSkill.trim()}
            >
              Request
            </button>
          </div>
        )}

        {error && (
          <p className="form-error">
            {error}
          </p>
        )}

        <div className="onboarding-actions">
          {onBack && (
            <button
              type="button"
              className="onboarding-back-button"
              onClick={onBack}
            >
              Back
            </button>
          )}

          <button
            type="submit"
            className={type === "learn" ? "onboarding-next-button is-learn" : "onboarding-next-button"}
            disabled={loading}
          >
            {loading
              ? "Saving..."
              : "Continue"}
          </button>
        </div>
      </form>
    </div>
  );
}