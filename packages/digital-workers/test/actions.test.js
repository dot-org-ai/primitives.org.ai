/**
 * Tests for worker actions module
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createWorkflowRuntime } from 'ai-workflows';
import { handleNotify, handleAsk, handleApprove, handleDecide, handleDo, workers, notify, ask, decide, } from '../src/actions.js';
import { approve } from '../src/approve.js';
// Mock WorkflowContext
const createMockContext = () => {
    const handlers = {};
    return {
        send: vi.fn().mockResolvedValue(undefined),
        do: vi.fn().mockImplementation(async (event, data) => {
            // Simulate action execution
            if (event === 'Worker.notify') {
                return { sent: true, via: ['slack'], messageId: 'msg_123' };
            }
            if (event === 'Worker.ask') {
                return { answer: 'test response', answeredAt: new Date() };
            }
            if (event === 'Worker.approve') {
                return { approved: true, approvedAt: new Date() };
            }
            if (event === 'Worker.decide') {
                return { choice: 'A', reasoning: 'Best option', confidence: 0.8 };
            }
            return {};
        }),
        try: vi.fn(),
        on: new Proxy({}, {
            get: (_, namespace) => {
                if (!handlers[namespace]) {
                    handlers[namespace] = {};
                }
                return new Proxy({}, {
                    get: (_, event) => {
                        return (handler) => {
                            handlers[namespace][event] = handler;
                        };
                    },
                });
            },
        }),
        every: {},
        state: {},
        log: vi.fn(),
    };
};
// Test fixtures
const alice = {
    id: 'alice',
    name: 'Alice',
    type: 'human',
    status: 'available',
    contacts: {
        email: 'alice@company.com',
        slack: { workspace: 'acme', user: 'U123' },
    },
};
const bob = {
    id: 'bob',
    name: 'Bob',
    type: 'human',
    status: 'available',
    contacts: {
        email: 'bob@company.com',
        slack: { workspace: 'acme', user: 'U456' },
    },
};
const engineering = {
    id: 'team_eng',
    name: 'Engineering',
    members: [{ id: 'alice' }, { id: 'bob' }],
    contacts: {
        slack: '#engineering',
        email: 'eng@company.com',
    },
    lead: { id: 'alice' },
};
describe('Action Handlers', () => {
    let mockContext;
    beforeEach(() => {
        mockContext = createMockContext();
    });
    describe('handleNotify', () => {
        it('should send notification to worker', async () => {
            const data = {
                actor: 'system',
                object: alice,
                action: 'notify',
                message: 'Hello Alice',
                via: 'slack',
            };
            const result = await handleNotify(data, mockContext);
            expect(result.sent).toBe(true);
            expect(result.via).toContain('slack');
            expect(result.messageId).toBeDefined();
        });
        it('should send to multiple channels', async () => {
            const data = {
                actor: 'system',
                object: alice,
                action: 'notify',
                message: 'Urgent message',
                via: ['slack', 'email'],
                priority: 'urgent',
            };
            const result = await handleNotify(data, mockContext);
            expect(result.sent).toBe(true);
            expect(result.delivery).toBeDefined();
        });
        it('should handle missing contacts', async () => {
            const data = {
                actor: 'system',
                object: { id: 'unknown' },
                action: 'notify',
                message: 'Test',
            };
            const result = await handleNotify(data, mockContext);
            expect(result.sent).toBe(false);
            expect(result.via).toHaveLength(0);
        });
        it('should emit notified event on success', async () => {
            const data = {
                actor: 'system',
                object: alice,
                action: 'notify',
                message: 'Test',
                via: 'slack',
            };
            await handleNotify(data, mockContext);
            expect(mockContext.send).toHaveBeenCalledWith('Worker.notified', expect.objectContaining({ message: 'Test' }));
        });
    });
    describe('handleAsk', () => {
        it('should send question to worker', async () => {
            const data = {
                actor: 'system',
                object: alice,
                action: 'ask',
                question: 'What is the status?',
                via: 'slack',
            };
            const result = await handleAsk(data, mockContext);
            expect(result.answer).toBeDefined();
            expect(result.answeredAt).toBeInstanceOf(Date);
            expect(result.via).toBe('slack');
        });
        it('should throw if no channel available', async () => {
            const data = {
                actor: 'system',
                object: { id: 'unknown' },
                action: 'ask',
                question: 'Test?',
            };
            await expect(handleAsk(data, mockContext)).rejects.toThrow('No valid channel available');
        });
    });
    describe('handleApprove', () => {
        it('should send approval request', async () => {
            const data = {
                actor: { id: 'system' },
                object: alice, // Use alice which has contacts
                action: 'approve',
                request: 'Expense: $500',
                via: 'slack',
            };
            const result = await handleApprove(data, mockContext);
            expect(result.approvedAt).toBeInstanceOf(Date);
            expect(result.via).toBe('slack');
        });
        it('should emit approved/rejected event', async () => {
            const data = {
                actor: { id: 'system' },
                object: alice, // Use alice which has contacts
                action: 'approve',
                request: 'Test',
                via: 'slack',
            };
            const result = await handleApprove(data, mockContext);
            // Default mock returns approved: false
            expect(mockContext.send).toHaveBeenCalledWith('Worker.rejected', expect.any(Object));
        });
    });
    describe('handleDecide', () => {
        it('should make a decision', async () => {
            const data = {
                actor: 'ai',
                object: 'decision',
                action: 'decide',
                options: ['A', 'B', 'C'],
                context: 'Choose the best option',
                criteria: ['cost', 'time'],
            };
            const result = await handleDecide(data, mockContext);
            expect(result.choice).toBeDefined();
            expect(result.reasoning).toBeDefined();
            expect(result.confidence).toBeGreaterThan(0);
        });
        it('should emit decided event', async () => {
            const data = {
                actor: 'ai',
                object: 'decision',
                action: 'decide',
                options: ['X', 'Y'],
            };
            await handleDecide(data, mockContext);
            expect(mockContext.send).toHaveBeenCalledWith('Worker.decided', expect.any(Object));
        });
    });
    describe('handleDo', () => {
        it('should execute task', async () => {
            const data = {
                actor: { id: 'agent_1' },
                object: 'production',
                action: 'do',
                instruction: 'Deploy v2.0',
            };
            const result = await handleDo(data, mockContext);
            expect(result.success).toBe(true);
            expect(result.duration).toBeDefined();
            expect(result.steps).toBeDefined();
        });
        it('should retry on failure', async () => {
            const data = {
                actor: { id: 'agent_1' },
                object: 'task',
                action: 'do',
                instruction: 'Flaky task',
                maxRetries: 2,
            };
            const result = await handleDo(data, mockContext);
            // Should track retry attempts in steps
            expect(result.steps?.length).toBeGreaterThan(0);
        });
    });
});
describe('workers extension', () => {
    it('registers every handler on a context', () => {
        const registered = {};
        const on = {
            Worker: new Proxy({}, {
                get: (_, event) => (handler) => {
                    registered[event] = handler;
                },
            }),
        };
        workers.install?.({ ...createMockContext(), on });
        expect(registered).toEqual({
            notify: handleNotify,
            ask: handleAsk,
            approve: handleApprove,
            decide: handleDecide,
            do: handleDo,
        });
    });
    it('registers the handlers its verbs dispatch to', async () => {
        const { $, getEventRegistry } = createWorkflowRuntime();
        const members = workers.members($);
        workers.install?.({ ...$, ...members });
        expect(getEventRegistry().map(({ noun, event }) => `${noun}.${event}`)).toEqual([
            'Worker.notify',
            'Worker.ask',
            'Worker.approve',
            'Worker.decide',
            'Worker.do',
        ]);
        const result = await members.notify(alice, 'Hello', { via: 'slack' });
        expect(result.via).toEqual(['slack']);
    });
    it('adds only the worker verbs', () => {
        const members = workers.members(createMockContext());
        expect(Object.keys(members)).toEqual(['notify', 'ask', 'approve', 'decide']);
    });
});
describe('workers extension verbs', () => {
    let mockContext;
    const extend = () => workers.members(mockContext);
    beforeEach(() => {
        mockContext = createMockContext();
    });
    it('should extend context with notify', async () => {
        const $ = extend();
        const result = await $.notify(alice, 'Test message', { via: 'slack' });
        expect(mockContext.do).toHaveBeenCalledWith('Worker.notify', expect.objectContaining({
            action: 'notify',
            message: 'Test message',
        }));
        expect(result.sent).toBe(true);
    });
    it('should extend context with ask', async () => {
        const $ = extend();
        const result = await $.ask(alice, 'Question?');
        expect(mockContext.do).toHaveBeenCalledWith('Worker.ask', expect.objectContaining({
            action: 'ask',
            question: 'Question?',
        }));
        expect(result.answer).toBeDefined();
    });
    it('should extend context with approve', async () => {
        const $ = extend();
        const result = await $.approve('Request', alice);
        expect(mockContext.do).toHaveBeenCalledWith('Worker.approve', expect.objectContaining({
            action: 'approve',
            request: 'Request',
        }));
        expect(result.approved).toBe(true);
    });
    it('should extend context with decide', async () => {
        const $ = extend();
        const result = await $.decide({
            options: ['A', 'B'],
            criteria: ['speed'],
        });
        expect(mockContext.do).toHaveBeenCalledWith('Worker.decide', expect.objectContaining({
            action: 'decide',
            options: ['A', 'B'],
        }));
        expect(result.choice).toBeDefined();
    });
    it('should leave the original context members alone', () => {
        const { send, do: run, state, log } = mockContext;
        const members = extend();
        expect(Object.keys(members).filter((key) => key in mockContext)).toEqual([]);
        expect(mockContext).toMatchObject({ send, do: run, state, log });
        expect('notify' in mockContext).toBe(false);
    });
});
describe('Standalone Functions', () => {
    describe('notify', () => {
        it('should send notification to worker', async () => {
            const result = await notify(alice, 'Hello', { via: 'slack' });
            expect(result.sent).toBe(true);
            expect(result.messageId).toBeDefined();
        });
        it('should send to team', async () => {
            const result = await notify(engineering, 'Team update', { via: 'slack' });
            expect(result.via).toContain('slack');
        });
        it('should handle string target', async () => {
            const result = await notify('user_123', 'Test');
            expect(result).toBeDefined();
        });
    });
    describe('ask', () => {
        it('should ask worker a question', async () => {
            const result = await ask(alice, 'What is the status?', { via: 'slack' });
            expect(result.answer).toBeDefined();
            expect(result.answeredAt).toBeInstanceOf(Date);
        });
        it('should throw if no channel available', async () => {
            await expect(ask({ id: 'unknown' }, 'Test?')).rejects.toThrow();
        });
    });
    describe('approve', () => {
        it('should request approval', async () => {
            const result = await approve('Request', alice, { via: 'slack' });
            expect(result.approvedAt).toBeInstanceOf(Date);
        });
        it('should support batch approval', async () => {
            const results = await approve.batch(['Request 1', 'Request 2'], alice, { via: 'slack' });
            expect(results).toHaveLength(2);
        });
        it('should support any approver', async () => {
            const result = await approve.any('Urgent', [alice, bob], { via: 'slack' });
            expect(result.approvedAt).toBeInstanceOf(Date);
        });
        it('should support all approvers', async () => {
            const result = await approve.all('Major change', [alice, bob], { via: 'slack' });
            expect(result.approvals).toBeDefined();
        });
    });
    describe('decide', () => {
        it('should make a decision', async () => {
            const result = await decide({
                options: ['A', 'B', 'C'],
                context: 'Choose wisely',
                criteria: ['cost'],
            });
            expect(result.choice).toBeDefined();
            expect(result.reasoning).toBeDefined();
        });
    });
});
describe('Target Resolution', () => {
    describe('Worker target', () => {
        it('should extract contacts from worker', async () => {
            const result = await notify(alice, 'Test', { via: 'email' });
            expect(result.via).toContain('email');
        });
    });
    describe('Team target', () => {
        it('should use team contacts', async () => {
            const result = await notify(engineering, 'Team message', { via: 'slack' });
            expect(result.via).toContain('slack');
        });
    });
    describe('WorkerRef target', () => {
        it('should handle minimal reference', async () => {
            const result = await notify({ id: 'user_1' }, 'Test');
            expect(result).toBeDefined();
        });
    });
    describe('String target', () => {
        it('should handle string ID', async () => {
            const result = await notify('user_123', 'Test');
            expect(result).toBeDefined();
        });
    });
});
describe('Channel Resolution', () => {
    it('should use specified channel', async () => {
        const result = await notify(alice, 'Test', { via: 'email' });
        expect(result.via).toContain('email');
    });
    it('should use multiple channels', async () => {
        const result = await notify(alice, 'Urgent', {
            via: ['slack', 'email'],
            priority: 'urgent',
        });
        expect(result.delivery?.length).toBeGreaterThan(0);
    });
    it('should fallback to available channel', async () => {
        const result = await notify(alice, 'Test');
        expect(result.via.length).toBeGreaterThan(0);
    });
    it('should prioritize urgent channels', async () => {
        const result = await notify(alice, 'Urgent!', { priority: 'urgent' });
        // Should try slack/sms/phone for urgent
        expect(result).toBeDefined();
    });
});
