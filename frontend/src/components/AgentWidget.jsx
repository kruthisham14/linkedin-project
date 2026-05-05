import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { FaRobot, FaPaperPlane, FaStar, FaTimes } from 'react-icons/fa';
import { makeApi } from '../api';
import { useMockData } from '../context/MockDataContext';

const SYMBOL_DARK = '#3d2654';

const AgentWidget = () => {
  const { authToken, userProfile, userRole } = useMockData();
  const api = useMemo(() => makeApi({ getAuthToken: () => authToken }), [authToken]);
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 'm1',
      role: 'agent',
      text: "Hi! I'm your Copilot. Ask me to draft outreach, summarize applicants, write job descriptions, improve your LinkedIn headline, or answer any career question.",
    },
  ]);
  const bottomRef = useRef(null);

  const canSend = input.trim().length > 0 && !sending;

  // Auto-scroll to latest message
  useEffect(() => {
    if (isOpen) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  const buildContext = useCallback(() => {
    const ctx = {};
    if (userRole) ctx.user_role = userRole;
    if (userProfile?.displayName) ctx.user_name = userProfile.displayName;
    if (userProfile?.headline) ctx.user_headline = userProfile.headline;
    return Object.keys(ctx).length ? ctx : null;
  }, [userRole, userProfile]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    // Build history for multi-turn memory (skip the initial greeting)
    const history = messages
      .filter((m) => m.id !== 'm1')
      .map((m) => ({ role: m.role, text: m.text }));

    try {
      const data = await api.ai.chat({
        prompt: text,
        history,
        context: buildContext(),
      });

      const reply =
        (typeof data === 'string' ? data : null) ||
        data?.reply ||
        data?.message ||
        data?.text ||
        data?.data?.reply ||
        'No response from the agent. Please try again.';

      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'agent', text: reply },
      ]);
    } catch (e) {
      const errText = e?.response?.data?.detail || e?.message || 'Request failed';
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'agent', text: `⚠️ ${errText}` },
      ]);
    } finally {
      setSending(false);
    }
  }, [api, input, sending, messages, buildContext]);

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '0',
        right: '24px',
        width: '320px',
        backgroundColor: '#fff',
        borderTopLeftRadius: '8px',
        borderTopRightRadius: '8px',
        border: '1px solid #e0e0df',
        borderBottom: 'none',
        boxShadow: isOpen ? '0 8px 32px rgba(0,0,0,0.18)' : '0 4px 12px rgba(0,0,0,0.08)',
        zIndex: 2000,
        display: 'flex',
        flexDirection: 'column',
        transition: 'height 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.1), box-shadow 0.3s ease',
        height: isOpen ? '460px' : '48px',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Collapse Copilot' : 'Expand Copilot'}
        onClick={() => setIsOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsOpen((v) => !v); }
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          height: '48px',
          borderBottom: isOpen ? '1px solid #e0e0df' : 'none',
          cursor: 'pointer',
          backgroundColor: '#fff',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ position: 'relative', width: '32px', height: '32px', flex: '0 0 auto' }}>
            <div
              style={{
                width: '32px', height: '32px', borderRadius: '50%',
                backgroundColor: '#0A66C2', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <FaRobot size={16} />
            </div>
            <div
              style={{
                position: 'absolute', right: '-2px', bottom: '-2px',
                width: '14px', height: '14px', borderRadius: '50%',
                backgroundColor: SYMBOL_DARK,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: '2px solid #fff', color: '#fff',
              }}
            >
              <FaStar size={8} />
            </div>
          </div>
          <span style={{ fontSize: '14px', fontWeight: 600, color: '#111' }}>Copilot</span>
          {sending && (
            <span style={{ fontSize: '11px', color: '#0A66C2', marginLeft: '4px' }}>thinking…</span>
          )}
        </div>
        {isOpen && (
          <FaTimes
            size={14}
            color="#666"
            onClick={(e) => { e.stopPropagation(); setIsOpen(false); }}
            style={{ cursor: 'pointer' }}
          />
        )}
      </div>

      {/* Chat body */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          opacity: isOpen ? 1 : 0,
          transition: 'opacity 0.25s ease',
          minHeight: 0,
        }}
      >
        {/* Suggested prompts (only when no user messages yet) */}
        {messages.length === 1 && isOpen && (
          <div style={{ padding: '8px 12px 0', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {[
              'Draft outreach for a candidate',
              'Write a job description',
              'Improve my headline',
              'Suggest interview questions',
            ].map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => { setInput(prompt); }}
                style={{
                  fontSize: '11px', padding: '4px 10px', borderRadius: '20px',
                  border: '1px solid #0A66C2', color: '#0A66C2',
                  backgroundColor: 'transparent', cursor: 'pointer',
                }}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {/* Messages */}
        <div style={{ flex: 1, padding: '12px', overflowY: 'auto', backgroundColor: '#f3f2ef' }}>
          {messages.map((m) => (
            <div
              key={m.id}
              style={{
                display: 'flex',
                justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start',
                marginBottom: '10px',
              }}
            >
              <div
                style={{
                  maxWidth: '88%',
                  padding: '9px 12px',
                  borderRadius: '12px',
                  backgroundColor: m.role === 'user' ? '#0A66C2' : '#fff',
                  color: m.role === 'user' ? '#fff' : '#111',
                  border: m.role === 'user' ? 'none' : '1px solid #e0e0df',
                  fontSize: '13px',
                  lineHeight: 1.45,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {m.text}
              </div>
            </div>
          ))}
          {sending && (
            <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: '10px' }}>
              <div style={{ padding: '9px 14px', borderRadius: '12px', backgroundColor: '#fff', border: '1px solid #e0e0df', fontSize: '18px', letterSpacing: '3px', color: '#999' }}>
                ···
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input bar */}
        <div style={{ padding: '10px', borderTop: '1px solid #e0e0df', backgroundColor: '#fff', flexShrink: 0 }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder="Ask the agent…"
              disabled={sending}
              style={{
                flex: 1, height: '36px', borderRadius: '8px',
                border: '1px solid #cfcfce', padding: '0 10px',
                outline: 'none', fontSize: '13px', backgroundColor: '#fff',
              }}
            />
            <button
              onClick={send}
              disabled={!canSend}
              aria-busy={sending}
              aria-label="Send"
              style={{
                width: '36px', height: '36px', borderRadius: '8px',
                border: 'none',
                backgroundColor: canSend ? '#004182' : '#e0e0df',
                color: canSend ? '#fff' : '#999',
                cursor: canSend ? 'pointer' : 'default',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FaPaperPlane size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AgentWidget;
