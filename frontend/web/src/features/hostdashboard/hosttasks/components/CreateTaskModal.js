import React from 'react';
import PropTypes from 'prop-types';
import { LuX } from 'react-icons/lu';
import { getTodayString } from '../utils/taskFilters';
import { TASK_TYPE_OPTIONS } from '../utils/taskTypeOptions';
import ChecklistSection from './ChecklistSection';

const noop = () => {};

const CreateTaskModal = ({
    isOpen,
    newTask,
    propertyOptions,
    assigneeOptions,
    checklistItems,
    onInputChange,
    onPropertyChange,
    onAssigneeChange,
    onFileChange,
    onSubmit,
    onCancel,
    onAddChecklistItem,
    onToggleChecklistItem,
    onRemoveChecklistItem,
    isSubmitting,
}) => {
    if (!isOpen) return null;

    // A task made from a guest message belongs to that guest's booking, and the booking belongs to one property.
    // The server refuses another property, so the field is locked once the property name is known.
    const isLinkedToBooking = Boolean(newTask.guest_id && newTask.booking_id);
    const isPropertyLocked = isLinkedToBooking && Boolean(newTask.property);

    return (
        <>
            <button className="modal-backdrop" onClick={onCancel} aria-label="Close modal" />
            <div className="modal-overlay">
                <div className="modal-content-large">
                    <div className="modal-header">
                        <h3>Create Task</h3>
                        <button className="close-btn" onClick={onCancel}><LuX /></button>
                    </div>
                    <form onSubmit={onSubmit}>
                        <div className="form-group">
                            <label htmlFor='task-title'>Title</label>
                            <input type="text" id='task-title' name="title" value={newTask.title} onChange={onInputChange} placeholder="Repair broken patio light" required />
                        </div>
                        <div className="form-group">
                            <label htmlFor='task-description'>Description</label>
                            <textarea id='task-description' name="description" value={newTask.description} onChange={onInputChange} placeholder="Description here..." rows="3" required />
                        </div>
                        <div className="form-row-grid">
                            <div className="form-group">
                                <label htmlFor='task-property'>Property</label>
                                <select id='task-property' name="property" value={newTask.property_id} onChange={onPropertyChange} disabled={isPropertyLocked} required>
                                    <option value="" disabled hidden>Select Property</option>
                                    {propertyOptions.map(o => (
                                        <option key={o.id} value={o.id}>{o.label}</option>
                                    ))}
                                </select>
                                {isLinkedToBooking && (
                                    <small>Linked to this guest's booking, so the property cannot be changed.</small>
                                )}
                            </div>
                            <div className="form-group">
                                <label htmlFor='task-type'>Type</label>
                                <select id='task-type' name="type" value={newTask.type} onChange={onInputChange} required>
                                    {TASK_TYPE_OPTIONS.map(option => (
                                        <option key={option} value={option}>{option}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-group">
                                <label htmlFor='task-assignee'>Assignee</label>
                                <select id='task-assignee' name="assignee" value={newTask.assigneeSelection} onChange={onAssigneeChange} required>
                                    <option value="" disabled hidden>Select Assignee</option>
                                    {assigneeOptions.map(o => (
                                        <option key={o.id} value={o.id}>{o.label}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-group">
                                <label htmlFor='task-due-date'>Due Date</label>
                                <input type="date" id='task-due-date' name="dueDate" value={newTask.dueDate} min={getTodayString()} onChange={onInputChange} onClick={(e) => e.target.showPicker?.()} required />
                            </div>
                            <div className="form-group">
                                <label htmlFor='task-priority'>Priority</label>
                                <select id='task-priority' name="priority" value={newTask.priority} onChange={onInputChange} required>
                                    <option value="Low">Low</option>
                                    <option value="Medium">Medium</option>
                                    <option value="High">High</option>
                                    <option value="Urgent">Urgent</option>
                                </select>
                            </div>
                        </div>
                        <ChecklistSection
                            items={checklistItems}
                            loadError={null}
                            onAddItem={onAddChecklistItem}
                            onToggleChecked={onToggleChecklistItem}
                            onRemoveItem={onRemoveChecklistItem}
                            onRetryLoad={noop}
                        />

                        <div className="form-group">
                            <label htmlFor='task-attachments'>Attachments (optional)</label>
                            <div className="custom-file-upload">
                                <input type="file" id="file-upload" name="attachments" multiple accept="image/*,application/pdf" onChange={onFileChange} />
                                <label htmlFor="file-upload">
                                    <span className="upload-text">{newTask.attachments?.length > 0 ? `${newTask.attachments.length} file(s) selected` : 'Upload file...'}</span>
                                </label>
                            </div>
                        </div>
                        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'auto' }}>
                            <button type="button" className="btn-text" onClick={onCancel} disabled={isSubmitting}>Cancel</button>
                            <button type="submit" className="btn-create-green" disabled={isSubmitting}>{isSubmitting ? 'Creating...' : 'Create Task'}</button>
                        </div>
                    </form>
                </div>
            </div>
        </>
    );
};

CreateTaskModal.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    newTask: PropTypes.shape({
        title: PropTypes.string,
        description: PropTypes.string,
        property: PropTypes.string,
        property_id: PropTypes.string,
        guest_id: PropTypes.string,
        booking_id: PropTypes.string,
        bookingRef: PropTypes.string,
        type: PropTypes.string,
        assignee: PropTypes.string,
        assigneeSelection: PropTypes.string,
        assignee_team_member_id: PropTypes.string,
        dueDate: PropTypes.string,
        priority: PropTypes.string,
        attachments: PropTypes.array,
    }).isRequired,
    propertyOptions: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        label: PropTypes.string,
    })).isRequired,
    assigneeOptions: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        label: PropTypes.string,
    })).isRequired,
    checklistItems: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.string.isRequired,
        isRequired: PropTypes.bool,
        isChecked: PropTypes.bool,
    })).isRequired,
    onAddChecklistItem: PropTypes.func.isRequired,
    onToggleChecklistItem: PropTypes.func.isRequired,
    onRemoveChecklistItem: PropTypes.func.isRequired,
    onInputChange: PropTypes.func.isRequired,
    onPropertyChange: PropTypes.func.isRequired,
    onAssigneeChange: PropTypes.func.isRequired,
    onFileChange: PropTypes.func.isRequired,
    onSubmit: PropTypes.func.isRequired,
    onCancel: PropTypes.func.isRequired,
    isSubmitting: PropTypes.bool,
};

export default CreateTaskModal;
