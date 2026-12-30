'use client'

import React, { useState, useEffect, useRef } from "react";
import Sidebar from "./Sidebar";
import ReminderCenter from './ReminderCenter';
import Header from "./Header";
import CalendarView from "./CalendarView";
import CreateTaskPopup from "./CreateTaskPopup";
import TaskDetailDrawer from "./TaskDetailDrawer";
import PushTaskPopup from "./PushTaskPopup";
import Upcoming from "./Upcoming";
import ProjectBoards from './ProjectBoards';
import Search from "./Search";
import RecycleBin from "./RecycleBin";
import TodayView from "./TodayView";
import GoalsView from "./GoalsView";
import SkillsView from "./SkillsView";
import Scratchpad from "./Scratchpad/index";
import { useUI } from "../contexts/UIContext";
import { useTasks } from "../contexts/TaskContext";
import dayjs from "dayjs";
import { initializeProjectList, saveProjectList, renameProject } from "../service";

const DEFAULT_PROJECTS = ["Home", "Office", "Personal"];
const STORAGE_KEY = "todo-projects";

function MainView() {
	const [projects, setProjects] = useState([]);
	const projectsRef = useRef(null);
	const projectQueue = useRef(Promise.resolve());
	const { showSidebar, setShowSidebar, theme, setTheme, viewPage, setViewPage } = useUI();
	const {
		startDate,
		setStartDate,
		completedDate,
		setCompletedDate,
		showPopup,
		callPopup,
		onPopupClose,
		popupDate,
		popupTaskItem,
		fetchTasks,
		setSelectedProjects
	} = useTasks();

	useEffect(() => {
		let active = true;
		let initial = DEFAULT_PROJECTS;
		try {
			const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
			if (Array.isArray(stored) && stored.every(name => typeof name === 'string' && name.trim() === name && name.length > 0) && new Set(stored).size === stored.length) initial = stored;
		} catch (e) { console.error("Failed to parse stored projects:", e); }
		initializeProjectList(initial).then(names => {
			if (active) { projectsRef.current = names; setProjects(names); }
		}).catch(error => {
			console.error("Failed to load projects:", error);
			if (active) alert("Could not load projects. Please check the connection and reload.");
		});
		return () => { active = false; };
	}, []);

	const changeProjects = (change, remove, deleteIncomplete) => {
		projectQueue.current = projectQueue.current.then(async () => {
			if (!projectsRef.current) throw new Error("Projects have not loaded");
			const previous = projectsRef.current;
			const updated = await saveProjectList(previous, change(previous), remove, deleteIncomplete);
			projectsRef.current = updated;
			setProjects(updated);
			if (remove) {
				setSelectedProjects(prev => prev.filter(name => name !== remove));
				await fetchTasks();
			}
		}).catch(error => {
			console.error("Failed to save projects:", error);
			setProjects([...projectsRef.current]);
			alert("Could not save projects. Reload to check for changes before retrying.");
		});
		return projectQueue.current;
	};

	// Reset startDate to today when switching to Upcoming view
	useEffect(() => {
		if (viewPage === 'Upcoming') {
			setStartDate(dayjs().startOf('day'));
		}
	}, [viewPage, setStartDate]);


	const addProject = (projectName) => {
		const trimmed = projectName.trim();
		if (trimmed) {
			changeProjects(prev => prev.includes(trimmed) ? prev : [...prev, trimmed]);
		}
	};

	const handleRename = (oldName, newName) => {
		const pending = projectQueue.current.then(async () => {
			const names = await renameProject(oldName, newName);
			projectsRef.current = names;
			setProjects(names);
			setSelectedProjects(prev => prev.map(name => name === oldName ? newName : name));
			await fetchTasks();
		});
		projectQueue.current = pending.catch(() => {});
		return pending;
	};

	const reorderProjects = (newOrder) => {
		changeProjects(prev => {
			const ordered = newOrder.filter(name => prev.includes(name));
			return [...ordered, ...prev.filter(name => !ordered.includes(name))];
		});
	};

	const deleteProjectWithTasks = async (projectName, deleteIncomplete) => {
		return changeProjects(() => null, projectName, deleteIncomplete);
	};

	const dummySetDate = () => { };

	return (
		<div className="App">
			<div className={`app-container ${theme}`}>
				<Sidebar setShowPopup={callPopup} show={showSidebar} setShowSidebar={setShowSidebar} setTheme={setTheme} theme={theme} viewPage={viewPage} setViewPage={setViewPage} projects={projects} addProject={addProject} renameProject={handleRename} reorderProjects={reorderProjects} deleteProjectWithTasks={deleteProjectWithTasks} popupBlur={showPopup && theme === 'glass'} />
				<ReminderCenter />
				{showPopup && (<CreateTaskPopup setTrigger={onPopupClose} onPopupClose={onPopupClose} date={popupDate} projects={projects} theme={theme} task={popupTaskItem} />)}
				<TaskDetailDrawer />
				<PushTaskPopup />
				<div className={`content${showSidebar ? '' : ' hidden'} ${theme}${showPopup && theme === 'glass' ? ' popup-blur' : ''}`}>
					{viewPage === 'Upcoming' ? (
						<>
							<Header theme={theme} useDate={startDate} setDate={setStartDate} viewPage={viewPage} />
							<Upcoming />
						</>
					) : viewPage === 'Today' ? (
						<>
							<Header theme={theme} useDate={dayjs()} setDate={dummySetDate} viewPage={viewPage} />
							<TodayView />
						</>
					) : viewPage === 'Calendar' ? (
						<>
							<Header theme={theme} useDate={completedDate} setDate={setCompletedDate} viewPage={viewPage} />
							<CalendarView />
						</>
					) : viewPage === 'Boards' ? (
						<ProjectBoards refreshTasks={fetchTasks} />
					) : viewPage === 'Search' ? (
						<Search />
					) : viewPage === 'Recycle Bin' ? (
						<RecycleBin refreshTasks={fetchTasks} />
					) : viewPage === 'Goals' ? (
						<GoalsView />
					) : viewPage === 'Skills' ? (
						<SkillsView />
					) : viewPage === 'Scratchpad' ? (
						<Scratchpad refreshTasks={fetchTasks} projects={projects} theme={theme} />
					) : "Something went wrong"
					}
				</div>
			</div>
		</div>
	);
}

export default MainView;
