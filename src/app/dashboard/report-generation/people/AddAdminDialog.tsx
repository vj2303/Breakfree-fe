'use client';
import React, { useState } from 'react';
import { API_BASE_URL_WITH_API } from '../../../../lib/apiConfig';

/**
 * Lets an admin add another admin. There is no public sign-up: this and the
 * server's create-admin command are the only ways to become an admin.
 */
interface AddAdminDialogProps {
  onClose: () => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const inputClass =
  'border w-full p-3 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500';

const AddAdminDialog = ({ onClose }: AddAdminDialogProps) => {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const isValid = EMAIL_PATTERN.test(form.email.trim()) && form.firstName.trim().length > 0;

  const addAdmin = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE_URL_WITH_API}/auth/admins`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${localStorage.getItem('token') || ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: form.email.trim(),
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim() || undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setError(result.message || 'Could not add the admin.');
        return;
      }
      setDoneMessage(result.message);
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/20 flex items-center justify-center z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-admin-title"
    >
      <div className="bg-white p-6 rounded-lg shadow-lg w-full max-w-md">
        <h3 id="add-admin-title" className="font-bold mb-1 text-xl text-black">
          Add admin
        </h3>
        <p className="mb-4 text-sm text-gray-600">
          Admins can see and change everything in SkillSight. Their login details are emailed to them.
        </p>

        {doneMessage ? (
          <>
            <p className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800" role="status">
              {doneMessage}
            </p>
            <div className="flex justify-end mt-6">
              <button className="bg-gray-800 text-white px-6 py-2 rounded-lg hover:bg-gray-700" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="admin-first-name" className="block text-sm font-medium mb-1 text-black">
                    First name*
                  </label>
                  <input
                    id="admin-first-name"
                    className={inputClass}
                    value={form.firstName}
                    onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                    disabled={isSubmitting}
                  />
                </div>
                <div>
                  <label htmlFor="admin-last-name" className="block text-sm font-medium mb-1 text-black">
                    Last name
                  </label>
                  <input
                    id="admin-last-name"
                    className={inputClass}
                    value={form.lastName}
                    onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                    disabled={isSubmitting}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="admin-email" className="block text-sm font-medium mb-1 text-black">
                  Email*
                </label>
                <input
                  id="admin-email"
                  type="email"
                  className={inputClass}
                  placeholder="name@company.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  disabled={isSubmitting}
                />
              </div>
              {error && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button
                className="px-6 py-2 text-black hover:bg-gray-100 rounded disabled:opacity-50"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancel
              </button>
              <button
                className="bg-gray-800 text-white px-6 py-2 rounded-lg hover:bg-gray-700 disabled:opacity-50"
                onClick={addAdmin}
                disabled={isSubmitting || !isValid}
              >
                {isSubmitting ? 'Adding...' : 'Add admin'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AddAdminDialog;
