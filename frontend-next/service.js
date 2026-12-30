import axios from "axios";

const API_URL = process.env.NEXT_PUBLIC_BACKEND_URL;

export const initializeProjectList = async (names) =>
	(await axios.post(`${API_URL}/project-list/initialize`, names)).data;

export const renameProject = async (oldName, newName) =>
	(await axios.put(`${API_URL}/project-list/rename`, { oldName, newName })).data;

export const saveProjectList = async (previous, names, remove, deleteIncomplete) =>
	(await axios.put(`${API_URL}/project-list`, { previous, names, remove, deleteIncomplete })).data;

/**
 * Fetches all tasks from the backend
 * @param {string} more - Additional query parameters
 * @returns {Promise<Array>} Array of tasks
 * @throws {Error} If the request fails
 */
export const getTasks = (more = "") => {
	return axios.get(API_URL + "/all" + more, {
		params: { _t: Date.now() },
		headers: { 'Cache-Control': 'no-cache' }
	})
		.then(response => {
			return response.data;
		})
		.catch(error => {
			console.error("Error fetching tasks:", error);
			throw error;
		});
};

class RequestQueue {
    constructor() {
        this.queue = [];
        this.isProcessing = false;
    }

    enqueue(requestFn) {
        return new Promise((resolve, reject) => {
            this.queue.push(async () => {
                try {
                    const result = await requestFn();
                    resolve(result);
                } catch (error) {
                    reject(error);
                }
            });

            this.processQueue();
        });
    }

    async processQueue() {
        if (this.isProcessing || this.queue.length === 0) {
            return;
        }

        this.isProcessing = true;

        while (this.queue.length > 0) {
            const nextRequest = this.queue.shift();
            try {
                await nextRequest();
            } catch (error) {
                console.error("Queue request failed:", error);
                // Continue processing other requests even if one fails
            }
        }

        this.isProcessing = false;
    }
}

const globalMutationQueue = new RequestQueue();

export const getBoards = async () => (await axios.get(`${API_URL}/boards`)).data;
export const getWorkTimer = async () => (await axios.get(`${API_URL}/boards/timer`, { timeout: 10000 })).data || null;
export const pauseWorkTimer = id => globalMutationQueue.enqueue(() =>
	axios.post(`${API_URL}/boards/timer/${id}/pause`));
/**
 * @param {string} project
 * @param {boolean} enabled
 * @param {string} [archiveId]
 */
export const configureBoard = (project, enabled, archiveId) => globalMutationQueue.enqueue(() =>
	axios.put(`${API_URL}/boards`, {project, enabled, archiveId}));
export const popOutSubtask = (board, id, version, index) => globalMutationQueue.enqueue(() =>
    axios.post(`${API_URL}/boards/${board}/tickets/${id}/pop-out`, {version, index}));

export const addBoardTickets = (board, status, location, titles) => globalMutationQueue.enqueue(() =>
    axios.post(`${API_URL}/boards/${board}/tickets/bulk`, {status, location, titles}));

export const saveTicket = (board, ticket) => globalMutationQueue.enqueue(() =>
	axios.put(`${API_URL}/boards/${board}/tickets`, ticket));

export const recycleBoardItem = (board, id, version, index) => globalMutationQueue.enqueue(async () =>
    (await axios.delete(`${API_URL}/boards/${board}/tickets/${id}`, { params: { version, index } })).data);

export const listRecycledTasks = async () => (await axios.get(`${API_URL}/recycle-bin`, {timeout: 10000})).data;
export const listRecycledBoardItems = async () => (await axios.get(`${API_URL}/boards/recycle-bin`, {timeout: 10000})).data;

export const restoreTask = (id, deletedAt) => globalMutationQueue.enqueue(() => {
    const base = typeof id === 'string' ? 'boards/recycle-bin' : 'recycle-bin';
    return axios.post(`${API_URL}/${base}/${id}/restore`, null, { params: { deletedAt } });
});

/**
 * Updates a specific field of a task
 * @param {number} id - Task ID
 * @param {string} field - Field name to update
 * @param {*} value - New value for the field
 * @returns {Promise<Object>} TodoOperationResult ({ status, item, warning, nextTask })
 * @throws {Error} If the update fails
 */
export const updateField = async (id, field, value) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/update`, null, {
				params: {
					id: id,
					field: field,
					value: value.toString(),
				},
			});
			return response.data;
		} catch (error) {
			console.error(`Error updating task with id ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Updates several fields of an existing task in one request, preserving its ID.
 * @param {number} id - Task ID
 * @param {Object} fields - Field name to value map
 * @returns {Promise<Object>} TodoOperationResult ({ status, item, warning, nextTask })
 * @throws {Error} If the update fails
 */
export const updateTaskFields = async (id, fields) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/patch/${id}`, fields);
			return response.data;
		} catch (error) {
			console.error(`Error patching task with id ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Pushes a task: marks it complete and creates a deferred copy on `date`.
 * @param {number} id - Task ID
 * @param {string} reason - Required reason
 * @param {string} date - Destination date (YYYY-MM-DD)
 * @returns {Promise<Object>} PushResult ({ status, original, clone })
 * @throws {Error} If the push fails
 */
export const pushTask = async (id, reason, date) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/push`, null, {
				params: { id, reason, date },
			});
			return response.data;
		} catch (error) {
			console.error(`Error pushing task ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Adds a new task to the backend
 * @param {string} task - Task name
 * @param {string} tdate - Task date in YYYY-MM-DD format
 * @param {string} category - Task category
 * @param {number} priority - Task priority (0-4)
 * @param {string} repeatType - Repeat pattern type
 * @param {number} repeatDuration - Repeat duration value
 * @param {boolean} longTerm - Whether the task is long-term
 * @param {number|null} goalId - Linked goal id
 * @param {number|null} estimatedMinutes - Explicit estimate in minutes (set via a
 *   follow-up patch because /todo/add is query-param only)
 * @param {number|null} skillId - Linked skill id
 * @param {string|null} assignedTime - Time of day "HH:mm:ss", or null
 * @param {number|null} reminderMinutesBefore - Reminder offset in minutes, or null for none
 * @returns {Promise<Object>} Created task item
 * @throws {Error} If the creation fails
 */
export const addTask = async (task, tdate, category = "None", priority = 0, repeatType = "NONE", repeatDuration = 0, longTerm = false, goalId = null, estimatedMinutes = null, skillId = null, assignedTime = null, reminderMinutesBefore = null) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const params = {
				name: task,
				category: category,
				taskDate: tdate,
				priority: priority,
				repeatType: repeatType,
				repeatDuration: repeatDuration,
				longTerm: longTerm,
			};
			if (goalId != null) {
				params.goalId = goalId;
			}
			if (skillId != null) {
				params.skillId = skillId;
			}
			if (assignedTime != null) {
				params.assignedTime = assignedTime;
			}
			if (reminderMinutesBefore != null) {
				params.reminderMinutesBefore = reminderMinutesBefore;
			}
			const response = await axios.post(`${API_URL}/add`, null, { params });
			let item = response.data.item;
			// Same queue slot as the create so no other mutation can interleave.
			// Raw axios here (not updateTaskFields) to avoid re-entering the queue.
			if (estimatedMinutes != null && estimatedMinutes > 0) {
				try {
					const patch = await axios.post(`${API_URL}/patch/${item.id}`, {
						estimatedMinutes: String(estimatedMinutes),
					});
					if (patch.data.status?.startsWith('Error')) throw new Error(patch.data.status);
					item = patch.data.item ?? item;
				} catch {
					window.alert('Task created. Check the estimate before editing it again.');
				}
			}
			return item;
		} catch (error) {
			console.error('Error adding task:', error);
			throw error;
		}
	});
}

/**
 * Deletes a task by ID
 * @param {number} taskId - Task ID to delete
 * @returns {Promise<boolean>} True if deletion was successful
 * @throws {Error} If the deletion fails
 */
export const deleteTask = async (taskId) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.delete(`${API_URL}/delete/${taskId}`);
			return response.data;
		} catch (error) {
			console.error('Error deleting task:', error.message);
			throw error;
		}
	});
};

/**
 * Fetches the activity timeline for a task
 * @param {number} taskId - Task ID
 * @returns {Promise<Array>} Ordered list of TaskEvent objects
 * @throws {Error} If the request fails
 */
export const getTaskEvents = async (taskId) => {
	try {
		const response = await axios.get(`${API_URL}/events/${taskId}`);
		return response.data;
	} catch (error) {
		console.error(`Error fetching events for task ${taskId}:`, error);
		throw error;
	}
};

/**
 * Fetches the embedded checklist for a task
 * @param {number} taskId - Task ID
 * @returns {Promise<Array>} Ordered list of Subtask objects
 * @throws {Error} If the request fails
 */
export const getSubtasks = async (taskId) => {
	try {
		const response = await axios.get(`${API_URL}/subtasks/${taskId}`);
		return response.data;
	} catch (error) {
		console.error(`Error fetching subtasks for task ${taskId}:`, error);
		throw error;
	}
};

/**
 * Fetches checklist counts for every task that has subtasks
 * @returns {Promise<Array>} List of {taskId, total, done}
 * @throws {Error} If the request fails
 */
export const getSubtaskCounts = async () => {
	try {
		const response = await axios.get(`${API_URL}/subtasks/counts/all`);
		return response.data;
	} catch (error) {
		console.error('Error fetching subtask counts:', error);
		throw error;
	}
};

/**
 * Adds a checklist row to a task
 * @param {number} taskId - Parent task ID
 * @param {string} title - Subtask text
 * @returns {Promise<Object>} Created Subtask
 * @throws {Error} If the request fails
 */
export const addSubtask = async (taskId, title) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/subtasks/${taskId}`, { title });
			return response.data;
		} catch (error) {
			console.error(`Error adding subtask to task ${taskId}:`, error);
			throw error;
		}
	});
};

/**
 * Updates a checklist row (title and/or done)
 * @param {number} id - Subtask ID
 * @param {Object} fields - Field name to value map
 * @returns {Promise<Object>} Updated Subtask
 * @throws {Error} If the request fails
 */
export const updateSubtask = async (id, fields) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.patch(`${API_URL}/subtasks/item/${id}`, fields);
			return response.data;
		} catch (error) {
			console.error(`Error updating subtask ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Persists a new checklist order
 * @param {number} taskId - Parent task ID
 * @param {number[]} ids - Subtask IDs in display order
 * @returns {Promise<Array>} Reordered Subtask list
 * @throws {Error} If the request fails
 */
export const reorderSubtasks = async (taskId, ids) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/subtasks/${taskId}/reorder`, ids);
			return response.data;
		} catch (error) {
			console.error(`Error reordering subtasks for task ${taskId}:`, error);
			throw error;
		}
	});
};

/**
 * Deletes a checklist row
 * @param {number} id - Subtask ID
 * @returns {Promise<void>}
 * @throws {Error} If the request fails
 */
export const deleteSubtask = async (id) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			await axios.delete(`${API_URL}/subtasks/item/${id}`);
		} catch (error) {
			console.error(`Error deleting subtask ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Deletes a goal (linked tasks are unlinked, longTerm kept)
 * @param {number} id - Goal ID
 * @returns {Promise<void>}
 * @throws {Error} If the request fails
 */
export const deleteGoal = async (id) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			await axios.delete(`${API_URL}/goals/${id}`);
		} catch (error) {
			console.error(`Error deleting goal ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Fetches all goals with live progress
 * @returns {Promise<Array>} List of GoalView objects
 * @throws {Error} If the request fails
 */
export const getGoals = async () => {
	try {
		const response = await axios.get(`${API_URL}/goals`);
		return response.data;
	} catch (error) {
		console.error('Error fetching goals:', error);
		throw error;
	}
};

/**
 * Fetches a single goal with live progress
 * @param {number} id - Goal ID
 * @returns {Promise<Object>} GoalView
 * @throws {Error} If the request fails
 */
export const getGoal = async (id) => {
	try {
		const response = await axios.get(`${API_URL}/goals/${id}`);
		return response.data;
	} catch (error) {
		console.error(`Error fetching goal ${id}:`, error);
		throw error;
	}
};

/**
 * Creates a goal
 * @param {string} title - Goal title
 * @param {string} [kind] - GOAL | SKILL
 * @param {string} [mode] - METRIC | ROADMAP | REPS
 * @returns {Promise<Object>} Created GoalView
 * @throws {Error} If the request fails
 */
export const createGoal = async (title, kind = "GOAL", mode = "METRIC") => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/goals`, { title, kind, mode });
			return response.data;
		} catch (error) {
			console.error('Error creating goal:', error);
			throw error;
		}
	});
};

/**
 * Updates goal fields (title, mode, metric*, repsTarget)
 * @param {number} id - Goal ID
 * @param {Object} fields - Field name to value map
 * @returns {Promise<Object>} Updated GoalView
 * @throws {Error} If the request fails
 */
export const updateGoal = async (id, fields) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.patch(`${API_URL}/goals/${id}`, fields);
			return response.data;
		} catch (error) {
			console.error(`Error updating goal ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Manually completes (archives) a goal
 * @param {number} id - Goal ID
 * @returns {Promise<Object>} GoalView
 * @throws {Error} If the request fails
 */
export const completeGoal = async (id) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/goals/${id}/complete`);
			return response.data;
		} catch (error) {
			console.error(`Error completing goal ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Reopens a completed goal
 * @param {number} id - Goal ID
 * @returns {Promise<Object>} GoalView
 * @throws {Error} If the request fails
 */
export const reopenGoal = async (id) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/goals/${id}/reopen`);
			return response.data;
		} catch (error) {
			console.error(`Error reopening goal ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Fetches tasks linked to a goal
 * @param {number} id - Goal ID
 * @returns {Promise<Array>} List of TodoItem
 * @throws {Error} If the request fails
 */
export const getGoalTasks = async (id) => {
	try {
		const response = await axios.get(`${API_URL}/goals/${id}/tasks`);
		return response.data;
	} catch (error) {
		console.error(`Error fetching tasks for goal ${id}:`, error);
		throw error;
	}
};

/**
 * Creates a roadmap step (goal-linked task with roadmapOrder).
 * @param {number} goalId - Goal ID
 * @param {string} name - Step name
 * @param {string|null} [date] - YYYY-MM-DD, or null/undefined for backlog
 * @returns {Promise<Object>} TodoItem
 * @throws {Error} If the request fails
 */
export const addRoadmapStep = async (goalId, name, date = null) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const body = { name };
			if (date) body.date = date;
			const response = await axios.post(`${API_URL}/goals/${goalId}/roadmap/steps`, body);
			return response.data;
		} catch (error) {
			console.error(`Error adding roadmap step to goal ${goalId}:`, error);
			throw error;
		}
	});
};

/**
 * Reorders all roadmap steps of a goal.
 * @param {number} goalId - Goal ID
 * @param {number[]} orderedIds - Full ordered list of step task IDs
 * @returns {Promise<void>}
 * @throws {Error} If the request fails
 */
export const reorderRoadmap = async (goalId, orderedIds) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			await axios.post(`${API_URL}/goals/${goalId}/roadmap/reorder`, orderedIds);
		} catch (error) {
			console.error(`Error reordering roadmap for goal ${goalId}:`, error);
			throw error;
		}
	});
};

/**
 * Fetches practice occurrences for a skill (kind = SKILL goal)
 * @param {number} skillId - Skill goal ID
 * @returns {Promise<Array>} List of SkillOccurrence, newest first
 * @throws {Error} If the request fails
 */
export const getSkillOccurrences = async (skillId) => {
	try {
		const response = await axios.get(`${API_URL}/skills/${skillId}/occurrences`);
		return response.data;
	} catch (error) {
		console.error(`Error fetching occurrences for skill ${skillId}:`, error);
		throw error;
	}
};

/**
 * Logs one practice occurrence (duration and rating required)
 * @param {number} skillId - Skill goal ID
 * @param {Object} data - { date?, durationMinutes, rating }
 * @returns {Promise<Object>} Created SkillOccurrence
 * @throws {Error} If the request fails
 */
export const logSkillOccurrence = async (skillId, data) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const response = await axios.post(`${API_URL}/skills/${skillId}/occurrences`, {
				date: data?.date ?? null,
				durationMinutes: String(data?.durationMinutes ?? ''),
				rating: String(data?.rating ?? ''),
			});
			return response.data;
		} catch (error) {
			console.error(`Error logging occurrence for skill ${skillId}:`, error);
			throw error;
		}
	});
};

/**
 * Updates a skill occurrence (date and/or durationMinutes and/or rating)
 * @param {number} id - Occurrence ID
 * @param {Object} fields - Field name to value map (numbers as strings or numbers)
 * @returns {Promise<Object>} Updated SkillOccurrence
 * @throws {Error} If the request fails
 */
export const updateSkillOccurrence = async (id, fields) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			const payload = {};
			Object.entries(fields).forEach(([key, value]) => {
				payload[key] = value == null ? null : String(value);
			});
			const response = await axios.patch(`${API_URL}/skills/occurrences/${id}`, payload);
			return response.data;
		} catch (error) {
			console.error(`Error updating occurrence ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Deletes a skill occurrence
 * @param {number} id - Occurrence ID
 * @returns {Promise<void>}
 * @throws {Error} If the request fails
 */
export const deleteSkillOccurrence = async (id) => {
	return globalMutationQueue.enqueue(async () => {
		try {
			await axios.delete(`${API_URL}/skills/occurrences/${id}`);
		} catch (error) {
			console.error(`Error deleting occurrence ${id}:`, error);
			throw error;
		}
	});
};

/**
 * Fetches the scratchpad content
 * @returns {Promise<Object>} Scratchpad object with content string
 */
export const getScratchpad = async () => {
	try {
		const response = await axios.get(`${API_URL}/scratchpad/pages`);
		return response.data;
	} catch (error) {
		console.error('Error fetching scratchpad:', error);
		throw error;
	}
};

/**
 * Saves the scratchpad content
 * Reject stale writes instead of overwriting another tab.
 */
export const saveScratchpad = async (content, previous) => {
    const response = await axios.post(`${API_URL}/scratchpad/pages`, { content, previous });
    return response.data;
};

export const suggestIdeas = async (projects, ideas) =>
    (await axios.post(`${API_URL}/scratchpad/suggest`, { projects, ideas }, { timeout: 65000 })).data;

export const approveIdeas = async (previous, choices) =>
    (await axios.post(`${API_URL}/scratchpad/approve`, { previous, choices })).data;

export const moveUpcoming = move => axios.post(`${API_URL}/upcoming/move`, move);

export const getTaskForCopy = async id => (await axios.get(`${API_URL}/item/${id}`)).data;

export const ungroupUpcoming = (date, group) => axios.post(`${API_URL}/upcoming/ungroup`, {date, group});
