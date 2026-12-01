import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SearchBar } from './SearchBar';
import { LanguageContext } from '../../context/LanguageContext';

const openCalendar = () => {
    const view = render(
        <MemoryRouter>
            <LanguageContext.Provider value={{ language: 'en' }}>
                <SearchBar />
            </LanguageContext.Provider>
        </MemoryRouter>
    );
    fireEvent.focus(screen.getByRole('button', { name: 'Check in • out' }));
    return view;
};

describe('SearchBar date picker', () => {
    test('does not colour weekend days red, because every day shown can be booked', () => {
        const { container } = openCalendar();

        expect(container.querySelector('.Calendar__day')).not.toBeNull();
        expect(container.querySelector('.Calendar__day.-weekend')).toBeNull();
    });

    test('lists the weekdays from Monday to Sunday', () => {
        const { container } = openCalendar();

        const weekdays = [...container.querySelectorAll('.Calendar__weekDay')].map((day) => day.getAttribute('title'));

        expect(weekdays).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    });

    describe('calendar weekday columns', () => {
        test('places Mondays in the first column and Sundays in the last', () => {
            const { container } = openCalendar();
            const dayCells = [...container.querySelectorAll('.Calendar__day[aria-label]')];

            expect(dayCells.length).toBeGreaterThan(0);

            const weekdayColumns = {
                Monday: 0,
                Tuesday: 1,
                Wednesday: 2,
                Thursday: 3,
                Friday: 4,
                Saturday: 5,
                Sunday: 6,
            };

            dayCells.forEach((cell) => {
                const weekday = cell.getAttribute('aria-label').split(',')[0];
                const expectedColumn = weekdayColumns[weekday];
                const actualColumn = [...cell.parentElement.children].indexOf(cell);

                expect(expectedColumn).toBeDefined();
                expect(actualColumn).toBe(expectedColumn);
            });
        });
    });
});
