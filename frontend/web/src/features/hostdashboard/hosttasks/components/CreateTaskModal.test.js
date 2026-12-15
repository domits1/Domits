import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import CreateTaskModal from './CreateTaskModal.js';

describe('CreateTaskModal', () => {
    const newTask = {
        title: '',
        description: '',
        property_id: '',
        bookingRef: '',
        type: 'Cleaning',
        assignee: '',
        assigneeSelection: '',
        assignee_team_member_id: '',
        dueDate: '',
        priority: 'Medium',
        attachments: null,
    };

    const baseProps = {
        isOpen: true,
        newTask,
        propertyOptions: [{ id: 'prop-1', label: 'Villa Sunshine' }],
        assigneeOptions: [
            { id: 'host', label: 'Alex Host (Host)' },
            { id: 'member-1', label: 'housekeeper@example.com (Property Operations Manager)' },
        ],
        checklistItems: [],
        onInputChange: jest.fn(),
        onPropertyChange: jest.fn(),
        onAssigneeChange: jest.fn(),
        onFileChange: jest.fn(),
        onSubmit: jest.fn((e) => e.preventDefault()),
        onCancel: jest.fn(),
        onAddChecklistItem: jest.fn(),
        onToggleChecklistItem: jest.fn(),
        onRemoveChecklistItem: jest.fn(),
    };

    test('renders nothing when isOpen is false', () => {
        const { container } = render(<CreateTaskModal {...baseProps} isOpen={false} />);
        expect(container).toBeEmptyDOMElement();
    });

    test('does not show a booking reference field, because nothing saves it yet', () => {
        render(<CreateTaskModal {...baseProps} />);
        expect(screen.queryByLabelText('Booking Reference')).not.toBeInTheDocument();
    });

    describe('a task made from a guest message', () => {
        const linkedTask = { ...newTask, property: 'Villa Sunshine', property_id: 'prop-1', guest_id: 'guest-9', booking_id: 'booking-7' };

        test('locks the property, because the booking belongs to it, and says why', () => {
            render(<CreateTaskModal {...baseProps} newTask={linkedTask} />);

            expect(screen.getByLabelText('Property')).toBeDisabled();
            expect(screen.getByText(/Linked to this guest's booking/)).toBeInTheDocument();
        });

        test('keeps the property open until its name is known, so the host can still pick one', () => {
            render(<CreateTaskModal {...baseProps} newTask={{ ...linkedTask, property: '' }} />);

            expect(screen.getByLabelText('Property')).toBeEnabled();
        });

        test('leaves the property open for a task made by hand', () => {
            render(<CreateTaskModal {...baseProps} newTask={{ ...newTask, property: 'Villa Sunshine', property_id: 'prop-1' }} />);

            expect(screen.getByLabelText('Property')).toBeEnabled();
            expect(screen.queryByText(/Linked to this guest's booking/)).not.toBeInTheDocument();
        });
    });

    test('renders the property options and every assignee option, host and team members', () => {
        render(<CreateTaskModal {...baseProps} />);
        expect(screen.getByRole('option', { name: 'Villa Sunshine' })).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'Alex Host (Host)' })).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'housekeeper@example.com (Property Operations Manager)' })).toBeInTheDocument();
    });

    test('calls onAssigneeChange when selecting an assignee', () => {
        render(<CreateTaskModal {...baseProps} />);
        fireEvent.change(screen.getByLabelText('Assignee'), { target: { value: 'member-1' } });
        expect(baseProps.onAssigneeChange).toHaveBeenCalled();
    });

    test('calls onInputChange when typing into the title field', () => {
        render(<CreateTaskModal {...baseProps} />);
        fireEvent.change(screen.getByLabelText('Title'), { target: { name: 'title', value: 'Clean the pool' } });
        expect(baseProps.onInputChange).toHaveBeenCalled();
    });

    test('calls onSubmit when the form is submitted', () => {
        render(<CreateTaskModal {...baseProps} newTask={{ ...newTask, title: 'x', description: 'x', property_id: 'prop-1', dueDate: '2099-01-01', assignee: 'Alex Host', assigneeSelection: 'host' }} />);
        fireEvent.click(screen.getByRole('button', { name: 'Create Task' }));
        expect(baseProps.onSubmit).toHaveBeenCalled();
    });

    test('calls onCancel from the backdrop and the Cancel button', () => {
        const onCancel = jest.fn();
        render(<CreateTaskModal {...baseProps} onCancel={onCancel} />);

        fireEvent.click(screen.getByLabelText('Close modal'));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onCancel).toHaveBeenCalledTimes(2);
    });

    test('disables the submit button and shows a busy label while isSubmitting is true', () => {
        render(<CreateTaskModal {...baseProps} isSubmitting />);

        const button = screen.getByRole('button', { name: 'Creating...' });
        expect(button).toBeDisabled();
    });

    test('does not disable the submit button by default', () => {
        render(<CreateTaskModal {...baseProps} />);

        expect(screen.getByRole('button', { name: 'Create Task' })).not.toBeDisabled();
    });

    test('renders draft checklist items and wires toggle/remove through to the parent', () => {
        const item = { id: 'draft-1', title: 'Deep cleaning', isRequired: true, isChecked: false };
        const { container } = render(<CreateTaskModal {...baseProps} checklistItems={[item]} />);

        expect(screen.getByText('Deep cleaning')).toBeInTheDocument();

        fireEvent.click(container.querySelector('.checklist-item-row input[type="checkbox"]'));
        expect(baseProps.onToggleChecklistItem).toHaveBeenCalledWith(item);

        fireEvent.click(screen.getByRole('button', { name: 'Remove Deep cleaning' }));
        expect(baseProps.onRemoveChecklistItem).toHaveBeenCalledWith('draft-1');
    });

    test('adds a checklist item from the form and wires it through to the parent', () => {
        render(<CreateTaskModal {...baseProps} />);

        fireEvent.change(screen.getByLabelText('New checklist item title'), { target: { value: 'Check AC' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));

        expect(baseProps.onAddChecklistItem).toHaveBeenCalledWith({ title: 'Check AC', isRequired: true });
    });
});
