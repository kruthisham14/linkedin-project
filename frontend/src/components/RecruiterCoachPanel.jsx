import React, { useMemo, useRef, useState } from 'react';
import { FaPaperPlane, FaRobot, FaSyncAlt, FaTimes, FaLightbulb } from 'react-icons/fa';
import { makeApi } from '../api';

const STARTER_PROMPTS = [
  'How can I improve my job posting to attract more applicants?',
  'What interview questions should I ask for a Software Engineer role?',
  'How can I reduce time-to-hire for technical positions?',
  'What are best practices for writing a compelling job description?',
  'How should I evaluate candidates for a remote position?',
];

function buildRecruiterContext(userProfile, jobs = []) {
  const company = userProfile?.company_name || '';
  const industry = userProfile?.company_industry || '';
  const name = userProfile?.displayName || 'Recruiter';
  const recentJobs = (jobs || [])
    .slice(0, 5)
    .map((j) => `${j.title || j.job_title || 'Role'} (${j.status || 'open'})`)
    .join(', ');

  return [
    `Recruiter: ${name}`,
    company ? `Company: ${company}` : '',
    industry ? `Industry: ${industry}` : '',
    recentJobs ? `Recent job postings: ${recentJobs}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export default function RecruiterCoachPanel({ authToken, userProfile, jobs = [] }) {
  const api = useMemo(() => makeApi({ getAuthToken: () => authToken }), [authToken]);

  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: "Hi! I'm your Recruiting Coach. Ask me anything about hiring, job descriptions, candidate evaluation, or interview strategy.",
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  const scrollToBottom = () => {
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const sendMessage = async (text) => {
    const question = (text || input).trim();
    if (!question || loading) return;

    setInput('');
    setError('');
    setMessages((prev) => [...prev, { role: 'user', text: question }]);
    setLoading(true);
    scrollToBottom();

    const context = buildRecruiterContext(userProfile, jobs);
    const resumeText = `${context}\n\nQuestion: ${question}`;

    try {
      const payload = {
        intent: 'career_coach.profile_tailor',
        job: {
          id: 'recruiter-coach',
          title: 'Recruiter Coach Query',
          description: question,
          requirements: context,
        },
        profile: {
          headline: userProfile?.displayName || 'Recruiter',
          about: context,
          skills: userProfile?.company_industry ? [userProfile.company_industry] : [],
          resumeText,
        },
      };

      const raw = await api.ai.careerCoach(payload);
      const data = raw?.data ?? raw;

      const answer =
        data?.rationale ||
        data?.result?.rationale ||
        data?.aboutSuggestion ||
        data?.result?.about ||
        (Array.isArray(data?.bulletSuggestions) && data.bulletSuggestions.length
          ? data.bulletSuggestions.map((b) => (typeof b === 'string' ? b : b.text || '')).join('\n\n')
          : null) ||
        (Array.isArray(data?.result?.bullets) && data.result.bullets.length
          ? data.result.bullets.map((b) => (typeof b === 'string' ? b : b.text || '')).join('\n\n')
          : null) ||
        'I received a response but could not extract a clear answer. Please try rephrasing.';

      setMessages((prev) => [...prev, { role: 'assistant', text: answer }]);
    } catch (e) {
      setError(e?.message || 'Could not reach the AI service. Please try again.');
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: 'Sorry, I could not connect to the AI service right now. Please try again shortly.' },
      ]);
    } finally {
      setLoading(false);
      scrollToBottom();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div
      className="card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '520px',
        padding: 0,
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '14px 20px',
          borderBottom: '1px solid #e0e0df',
          background: 'linear-gradient(90deg, #0A66C2 0%, #004182 100%)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          borderRadius: '8px 8px 0 0',
        }}
      >
        <FaRobot size={20} color="#fff" />
        <div>
          <div style={{ fontWeight: '700', fontSize: '15px', color: '#fff' }}>Recruiting Coach</div>
          <div style={{ fontSize: '12px', color: '#cce4f7' }}>AI-powered hiring advisor</div>
        </div>
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {messages.map((msg, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
            }}
          >
            <div
              style={{
                maxWidth: '82%',
                padding: '10px 14px',
                borderRadius: msg.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                background: msg.role === 'user' ? '#0A66C2' : '#f3f2ef',
                color: msg.role === 'user' ? '#fff' : '#000000e6',
                fontSize: '14px',
                lineHeight: '1.5',
                whiteSpace: 'pre-wrap',
              }}
            >
              {msg.text}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div style={{ padding: '10px 14px', borderRadius: '16px 16px 16px 4px', background: '#f3f2ef', fontSize: '14px', color: '#666', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FaSyncAlt size={12} style={{ animation: 'spin 1s linear infinite' }} />
              Thinking…
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Starter prompts */}
      {messages.length === 1 && !loading && (
        <div style={{ padding: '0 16px 10px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {STARTER_PROMPTS.map((p) => (
            <button
              key={p}
              onClick={() => sendMessage(p)}
              style={{
                background: 'none',
                border: '1px solid #0A66C2',
                color: '#0A66C2',
                borderRadius: '16px',
                padding: '4px 10px',
                fontSize: '12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <FaLightbulb size={10} />
              {p.length > 48 ? p.slice(0, 45) + '…' : p}
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <div style={{ padding: '12px 16px', borderTop: '1px solid #e0e0df', display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask about hiring, job descriptions, interview tips…"
          rows={2}
          style={{
            flex: 1,
            padding: '8px 12px',
            border: '1px solid #e0e0df',
            borderRadius: '8px',
            fontSize: '14px',
            resize: 'none',
            fontFamily: 'inherit',
            outline: 'none',
          }}
        />
        <button
          onClick={() => sendMessage()}
          disabled={!input.trim() || loading}
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '50%',
            border: 'none',
            background: input.trim() && !loading ? '#0A66C2' : '#ccc',
            color: '#fff',
            cursor: input.trim() && !loading ? 'pointer' : 'not-allowed',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <FaPaperPlane size={14} />
        </button>
      </div>

      {error && (
        <div style={{ padding: '4px 16px 8px', color: '#cc0000', fontSize: '12px' }}>{error}</div>
      )}

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
