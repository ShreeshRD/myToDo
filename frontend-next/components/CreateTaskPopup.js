'use client'

import React, { useState, useEffect, useRef } from "react";
import dayjs from "dayjs";
import Dropdown from "./Dropdown";
import DateComponent from "./DateComponent";
import TimeComponent from "./TimeComponent";
import CustomCheckbox from "./CustomCheckbox";
import { FaRegCircle, FaCircle, FaFlag } from "react-icons/fa";
import { BsArrowRepeat } from "react-icons/bs";
import { IoIosArrowBack, IoIosArrowForward } from "react-icons/io";
import '../styles/popup.scss'
import { useTasks } from "../contexts/TaskContext";
import { getGoals } from "../service";
import {
  PRIORITY_MAP,
  REPEAT_TYPE_MAP,
  PRIORITIES,
  REPEAT_OPTIONS,
  WEEKDAYS
} from '../lib/constants';
import {
  formatRepeatType,
  processCustomRepeat,
  getPriorityValue,
  getRepeatTypeValue,
  getRepeatDuration
} from '../lib/taskHelpers';

const NO_GOAL = 'No goal';

function CreateTaskPopup({ projects, theme, date, task }) {
  const { onPopupClose } = useTasks();
  const inputRef = useRef(null);

  // When editing a task, use its actual taskDate; otherwise use the provided date
  const getInitialDate = () => {
    if (task && task.taskDate) {
      return dayjs(task.taskDate);
    }
    // For "Overdue" or any invalid date string, fallback to today
    if (date && dayjs(date).isValid()) {
      return dayjs(date);
    }
    return dayjs();
  };
  const initialDate = getInitialDate();

  const [poptype, setPoptype] = useState("Add Task");
  const [taskName, setTaskName] = useState('');
  const [taskID, setTaskID] = useState(-1);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedProject, setSelectedProject] = useState('Project');
  const [selectedPriority, setSelectedPriority] = useState('P0');
  const [repeatType, setRepeatType] = useState("Repeat Type");
  const [repeatDuration, setRepeatDuration] = useState('');
  const [repeatCustom, setRepeatCustom] = useState(1);
  const [assignedTime, setAssignedTime] = useState(null);
  const [error, setError] = useState('');
  const [days, setDays] = useState([...WEEKDAYS]);
  const [order, setOrder] = useState(0);
  const [goals, setGoals] = useState([]);
  const [selectedGoalId, setSelectedGoalId] = useState(null);
  const [selectedSkillId, setSelectedSkillId] = useState(null);
  const [skillOptionsStatus, setSkillOptionsStatus] = useState('loading');
  // String state so the field can be empty (= no explicit estimate).
  const [estimatedMinutes, setEstimatedMinutes] = useState('');

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      getGoals()
        .then((rows) => {
          if (!cancelled) {
            setGoals(Array.isArray(rows) ? rows : []);
            setSkillOptionsStatus('ready');
          }
        })
        .catch((err) => {
          if (!cancelled) setSkillOptionsStatus('error');
          console.error('getGoals failed:', err);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (task) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPoptype("Update");
      setTaskName(task.name);
      setTaskID(task.id);
      setSelectedProject(task.category === "None" ? 'Project' : task.category);
      setSelectedPriority(`P${task.priority}`);
      setRepeatType(task.repeatType !== "NONE" ? formatRepeatType(task.repeatType) : 'Repeat Type');
      setRepeatCustom(task.repeatType === "SPECIFIC_WEEKDAYS" ? task.repeatDuration : 1);
      setDays(task.repeatType === "SPECIFIC_WEEKDAYS" ? processCustomRepeat(task.repeatDuration, [...WEEKDAYS]) : [...WEEKDAYS]);
      setRepeatDuration(task.repeatType === "SPECIFIC_WEEKDAYS" ? '' : (task.repeatDuration === 0 ? '' : task.repeatDuration));
      setOrder(task.dayOrder);
      setAssignedTime(task.assignedTime && task.assignedTime !== "null" ? dayjs(`${task.taskDate}T${task.assignedTime}`) : null);
      setSelectedGoalId(task.goalId ?? null);
      setSelectedSkillId(task.skillId ?? null);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEstimatedMinutes(task.estimatedMinutes > 0 ? String(task.estimatedMinutes) : '');
    }
  }, [task]);

  const activeGoals = goals.filter((g) => g.status === 'ACTIVE' && g.kind !== 'SKILL');
  const skills = goals.filter((g) => g.kind === 'SKILL');

  const goalTitleFor = (id) => {
    if (id == null) return NO_GOAL;
    const match = activeGoals.find((g) => String(g.id) === String(id));
    return match ? match.title : NO_GOAL;
  };

  const createTask = async () => {
    const formattedDate = selectedDate.format('YYYY-MM-DD');
    const projectToPass = selectedProject === 'Project' ? 'None' : selectedProject;
    const priorityValue = getPriorityValue(selectedPriority, PRIORITY_MAP);
    const repeatTypeValue = getRepeatTypeValue(repeatType, REPEAT_TYPE_MAP);
    const repeatDurationInt = getRepeatDuration(repeatTypeValue, repeatDuration, repeatCustom);
    const timeToPass = assignedTime ? assignedTime.format('HH:mm:ss') : null;
    const inProgress = task?.inProgress || false;
    const timeTaken = task?.timeTaken || 0;
    // Linking a goal marks the task long-term (backend enforces this too).
    const longTerm = selectedGoalId != null ? true : (task?.longTerm || false);
    // Only an empty field clears the estimate.
    const estimateInt = Number(estimatedMinutes);
    if (estimatedMinutes && (!/^\d+$/.test(estimatedMinutes) || !Number.isInteger(estimateInt) || estimateInt < 1 || estimateInt > 2147483647)) {
      window.alert('Enter a whole number of minutes between 1 and 2147483647.');
      return;
    }
    const estimateToPass = Number.isInteger(estimateInt) && estimateInt > 0 ? estimateInt : null;

    const saved = await onPopupClose(taskID, taskName, formattedDate, projectToPass, priorityValue, repeatTypeValue, repeatDurationInt, order, timeToPass, inProgress, timeTaken, longTerm, selectedGoalId, estimateToPass, selectedSkillId);
    if (saved === false) return;
    setTaskName('');
    setSelectedDate(dayjs());
  };

  const handleDayChange = (index) => {
    setDays((prevDays) => {
      const updatedDays = prevDays.map((day, i) =>
        i === index ? { ...day, checked: !day.checked } : day
      );
      const newVal = repeatCustom + (prevDays[index].checked ? -1 : 1) * 2 ** (6 - index);
      setRepeatCustom(newVal);
      return updatedDays;
    });
  };

  const handleTaskNameChange = (e) => {
    setTaskName(e.target.value);
  };

  const handleDateChange = (newDate) => {
    setSelectedDate(newDate);
  };

  const handleClosePopup = React.useCallback(() => {
    onPopupClose();
  }, [onPopupClose]);

  const handleInputKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      createTask();
    } else if (event.key === 'Escape') {
      handleClosePopup();
    }
  };

  const handleProjectSelect = (event) => {
    const selectedValue = event.target.textContent;
    // If "None" is selected, reset to "Project" placeholder
    setSelectedProject(selectedValue === 'None' ? 'Project' : selectedValue);
  };

  const handleGoalSelect = (event) => {
    const selectedValue = event.target.textContent;
    if (selectedValue === NO_GOAL) {
      setSelectedGoalId(null);
      return;
    }
    const match = activeGoals.find((g) => g.title === selectedValue);
    setSelectedGoalId(match ? match.id : null);
  };

  const handlePrioritySelect = (event) => {
    setSelectedPriority(event.target.textContent);
  };

  const handleRepeatTypeSelect = (event) => {
    setRepeatType(event.target.textContent);
  };

  const handleTimeChange = (newTime) => {
    setAssignedTime(newTime);
  };

  const handleDurationChange = (event) => {
    const value = event.target.value;
    if (value === '' || (Number(value) >= 1 && Number(value) <= 30)) {
      setRepeatDuration(value);
      setError('');
    } else {
      setError('Please enter a number between 1 and 30');
    }
  };

  const handleEstimateChange = (event) => {
    // Preserve invalid input for validation instead of silently stripping punctuation.
    const value = event.target.value;
    setEstimatedMinutes(value);
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      const taskPopupElement = document.querySelector('.taskPopup');
      if (taskPopupElement && taskPopupElement === event.target) {
        handleClosePopup();
      }
    };

    if (inputRef.current) inputRef.current.focus();
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [handleClosePopup]);

  const getPriorityIcon = () => {
    let color = 'inherit';
    let priorityNumber = '';

    if (selectedPriority === 'P0') {
      color = (theme === 'glass' || theme === 'dark') ? 'black' : 'white';
      priorityNumber = '0';
    }
    if (selectedPriority === 'P1') {
      color = '#d1453b';
      priorityNumber = '1';
    }
    if (selectedPriority === 'P2') {
      color = '#eb8909';
      priorityNumber = '2';
    }
    if (selectedPriority === 'P3') {
      color = '#246fe0';
      priorityNumber = '3';
    }
    if (selectedPriority === 'P4') {
      color = 'grey';
      priorityNumber = '4';
    }

    return (
      <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
        <FaFlag style={{ color, fontSize: '1.2rem' }} />
        {priorityNumber && <span style={{ fontSize: '0.9rem' }}>{priorityNumber}</span>}
      </span>
    );
  };

  const getRepeatIcon = () => {
    return <BsArrowRepeat style={{ color: (theme === 'glass' || theme === 'dark') ? 'black' : 'white', fontSize: '1.5rem' }} />;
  };

  return (
    <div className={`taskPopup ${theme}`}>
      <div className={`createTask ${theme}`}>
        <div className="date-nav-arrows">
          <IoIosArrowBack className="date-btns" onClick={() => setSelectedDate((prevDate) => prevDate.subtract(1, 'day'))} />
          <DateComponent selectedDate={selectedDate} handler={handleDateChange} theme={theme} location="popup" />
          <IoIosArrowForward className="date-btns" onClick={() => setSelectedDate((prevDate) => prevDate.add(1, 'day'))} />
        </div>
        <div className="task-text">
          <textarea
            className="no-background"
            placeholder="Task Name"
            value={taskName}
            onChange={handleTaskNameChange}
            onKeyDown={handleInputKeyDown}
            ref={inputRef}
            rows={3}
            maxLength={255}
          />
          <div className="char-counter">
            {taskName.length}/255
          </div>
        </div>
        <div className="task-options">
          <Dropdown placeholder={selectedProject} items={['None', ...projects]} handler={handleProjectSelect} />
          <Dropdown
            placeholder={goalTitleFor(selectedGoalId)}
            items={[NO_GOAL, ...activeGoals.map((g) => g.title)]}
            handler={handleGoalSelect}
          />
          <Dropdown
            label="Skill"
            disabled={skillOptionsStatus !== 'ready'}
            placeholder={skills.find((skill) => skill.id === selectedSkillId)?.title ??
              (skillOptionsStatus === 'loading' ? 'Loading skills…' : skillOptionsStatus === 'error' ? 'Could not load skills' : 'No skill')}
            items={['No skill', ...skills.map((skill) => skill.title + (skill.status === 'COMPLETED' ? ' (completed)' : ''))]}
            handler={(_, index) => setSelectedSkillId(index === 0 ? null : skills[index - 1].id)}
          />
          <div className="split-dropdowns">
            <Dropdown placeholder={getPriorityIcon()} items={PRIORITIES} handler={handlePrioritySelect} />
            <Dropdown placeholder={getRepeatIcon()} items={REPEAT_OPTIONS} handler={handleRepeatTypeSelect} />
          </div>
          <TimeComponent selectedTime={assignedTime} handler={handleTimeChange} theme={theme} />

          <input
            type="text"
            inputMode="numeric"
            className="no-background"
            placeholder="Estimate (min)"
            min={1}
            value={estimatedMinutes}
            onChange={handleEstimateChange}
          />

          {repeatType !== "Repeat Type" && repeatType !== "Off" && repeatType !== "Specific Weekdays" && (
            <input
              type="text"
              className="no-background"
              placeholder="Duration"
              value={repeatDuration}
              onChange={handleDurationChange}
            />
          )}
          {repeatType === "Specific Weekdays" && (<div className="weekday-picker">
            {days.map((day, index) => (
              <CustomCheckbox
                key={day.day}
                checked={day.checked}
                onChange={() => { handleDayChange(index); }}
                icon={<FaRegCircle className="checkbox_icon_unchecked" />}
                checkedIcon={<FaCircle className="checkbox_icon_checked" />}
                letter={day.day[0]}
              />
            ))}
          </div>)}
        </div>
        <div className="bottom-btns">
          <button
            className={`btn cancel-btn ${theme}`}
            onClick={handleClosePopup}
          >
            Cancel
          </button>
          <button onClick={createTask} className="btn btn-primary add-btn" data-testid="add-task-btn">{poptype}</button>
        </div>
        {error && <p className="myerror">{error}</p>}
      </div>
    </div>
  )
}

export default CreateTaskPopup;
