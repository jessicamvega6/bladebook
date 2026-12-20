import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { useState } from 'react';
import { Field, PhoneField } from './harbor';

test('a password Field with reveal shows and hides what was typed', async () => {
  render(<Field label="Password" type="password" value="skate1234" onChange={vi.fn()} reveal />);
  const box = screen.getByLabelText('Password');
  expect(box).toHaveAttribute('type', 'password');

  await userEvent.click(screen.getByRole('button', { name: 'Show password' }));
  expect(box).toHaveAttribute('type', 'text');

  await userEvent.click(screen.getByRole('button', { name: 'Hide password' }));
  expect(box).toHaveAttribute('type', 'password');
});

test('a password Field without reveal has no Show button', () => {
  render(<Field label="Password" type="password" value="" onChange={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Show password' })).toBeNull();
});

test('a PhoneField tidies the number into (205) 555-0142 when the person leaves the box', async () => {
  function Form() {
    const [phone, setPhone] = useState('');
    return <><PhoneField label="Phone" value={phone} onChange={setPhone} /><Field label="Next" value="" onChange={vi.fn()} /></>;
  }
  render(<Form />);
  const box = screen.getByLabelText('Phone');
  expect(box).toHaveAttribute('type', 'tel');

  await userEvent.type(box, '205.555.0142');
  expect(box).toHaveValue('2055550142');

  await userEvent.click(screen.getByLabelText('Next'));
  expect(box).toHaveValue('(205) 555-0142');
});

test('a PhoneField leaves a number it cannot tidy as typed', async () => {
  const onChange = vi.fn();
  render(<><PhoneField label="Phone" value="+44 20 7946 0958" onChange={onChange} /><Field label="Next" value="" onChange={vi.fn()} /></>);
  await userEvent.click(screen.getByLabelText('Phone'));
  await userEvent.click(screen.getByLabelText('Next'));
  expect(onChange).not.toHaveBeenCalled();
});

test('a PhoneField refuses typed letters, +, dashes, brackets and spaces', async () => {
  function Form() {
    const [phone, setPhone] = useState('');
    return <PhoneField label="Phone" value={phone} onChange={setPhone} />;
  }
  render(<Form />);
  const box = screen.getByLabelText('Phone');
  expect(box).toHaveAttribute('inputmode', 'numeric');

  await userEvent.type(box, '+1 (205) 555-O142 ext');
  expect(box).toHaveValue('1205555142');
});

test('a PhoneField keeps just the digits of a pasted number, then tidies it', async () => {
  function Form() {
    const [phone, setPhone] = useState('');
    return <><PhoneField label="Phone" value={phone} onChange={setPhone} /><Field label="Next" value="" onChange={vi.fn()} /></>;
  }
  render(<Form />);
  const box = screen.getByLabelText('Phone');
  await userEvent.click(box);
  await userEvent.paste('+1 205.555.0142');
  expect(box).toHaveValue('12055550142');

  await userEvent.click(screen.getByLabelText('Next'));
  expect(box).toHaveValue('(205) 555-0142');
});

test('a PhoneField keeps its tidy marks while a digit is fixed inside the number', async () => {
  function Form() {
    const [phone, setPhone] = useState('(205) 555-0143');
    return <PhoneField label="Phone" value={phone} onChange={setPhone} />;
  }
  render(<Form />);
  const box = screen.getByLabelText('Phone');
  await userEvent.type(box, '{Backspace}2');
  expect(box).toHaveValue('(205) 555-0142');
});
