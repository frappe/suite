import { TransportError, type MutationRef, type Transport } from '@/platform/transport'

import { recordMutationFailure } from './errors'
import { canceled, isAbort, type Reads } from './reads'
import type { ChallengeHandler, OwnerRegistration, WriteOptions } from './types'

export class Writes {
  private tail: Promise<unknown> = Promise.resolve()
  private readonly held = new Set<Promise<unknown>>()
  private readonly challenges = new Map<string, ChallengeHandler>()
  private readonly listeners = new Map<string, Set<() => void>>()

  constructor(
    private readonly transport: Transport,
    private readonly reads: Reads,
    private readonly feedback: (error: Error) => void,
  ) {}

  async run<I, O>(
    reference: MutationRef<I, O>,
    input: I,
    registration: Promise<OwnerRegistration>,
    options: WriteOptions = {},
  ): Promise<O> {
    const prepare = async () => {
      options.signal?.throwIfAborted()
      const owner = await registration
      options.signal?.throwIfAborted()
      const policy = owner.policy(reference)
      if (policy.effects === undefined)
        throw new TypeError(`Missing mutation effects: ${reference.owner}.${reference.id}`)
      const effects = policy.effects === 'none' ? {} : policy.effects
      const touched = effects.touches?.(input) ?? []
      const partition = this.reads.access(policy, input, options.context)
      const optimisticReads = this.reads.optimistic(partition, input, effects.optimisticReads)
      const optimisticEntities = this.reads.entities.optimistic(
        partition,
        reference.entity?.tag ?? effects.entityTag,
        input,
        touched,
        effects.optimistic,
      )
      const rollback = () => {
        optimisticReads.rollback()
        optimisticEntities.rollback()
      }
      options.signal?.addEventListener('abort', rollback, { once: true })
      return { policy, effects, touched, partition, optimisticReads, optimisticEntities, rollback }
    }
    const attempt = async (prepared: ReturnType<typeof prepare>) => {
      const { policy, effects, touched, partition, optimisticReads, optimisticEntities, rollback } =
        await prepared
      try {
        options.signal?.throwIfAborted()
        const operation = policy.operation?.(reference, input) ?? reference
        const output = await canceled(
          this.transport.request(operation, input, {
            signal: options.signal,
            context: options.context,
            keepalive: options.keepalive,
          }),
          options.signal,
        )
        options.signal?.throwIfAborted()
        if (partition !== this.reads.access(policy, input, options.context))
          throw new DOMException('Aborted', 'AbortError')
        optimisticReads.commit()
        if (effects.failed) optimisticEntities.rollback(effects.failed(input, output))
        optimisticEntities.commit()
        this.reads.commit(output, reference.entity, partition)
        const invalidates =
          typeof effects.invalidates === 'function'
            ? effects.invalidates(input)
            : (effects.invalidates ?? [])
        this.reads.changed(
          touched,
          invalidates,
          effects.matches ? (queryInput) => effects.matches!(input, queryInput) : undefined,
        )
        effects.settled?.(input, output)
        for (const id of touched)
          for (const listener of this.listeners.get(id) ?? []) {
            try {
              listener()
            } catch (cause) {
              console.error(cause)
            }
          }
        return output
      } catch (cause) {
        rollback()
        throw cause
      } finally {
        options.signal?.removeEventListener('abort', rollback)
      }
    }
    const turn = (prepared: ReturnType<typeof prepare>) =>
      options.queued === false ? attempt(prepared) : this.enqueue(() => attempt(prepared))
    const first = prepare()
    first.catch(() => {})
    const retry = () => turn(prepare())
    try {
      return await canceled(
        this.hold(options.after, () => turn(first)),
        options.signal,
      )
    } catch (cause) {
      if (isAbort(cause)) throw cause
      const challenge =
        cause instanceof TransportError ? this.challenges.get(cause.type) : undefined
      if (challenge) {
        try {
          const output = await canceled(
            challenge(cause instanceof Error ? cause : new Error(String(cause)), retry),
            options.signal,
          )
          if (output !== undefined) {
            // SAFETY: the challenge retries this attempt, whose transport output is validated as O; undefined means the challenge declined.
            return output as O
          }
        } catch (error) {
          if (isAbort(error)) throw error
        }
      }
      options.signal?.throwIfAborted()
      recordMutationFailure(cause)
      if (!options.silent && cause instanceof Error) this.feedback(cause)
      throw cause
    }
  }

  private hold<O>(after: WriteOptions['after'], send: () => Promise<O>): Promise<O> {
    if (!after) return send()
    const sent = after().then(send, send)
    const holding = sent.catch(() => {})
    this.held.add(holding)
    void holding.finally(() => this.held.delete(holding))
    return sent
  }

  private enqueue<O>(attempt: () => Promise<O>): Promise<O> {
    const work = this.tail.then(attempt, attempt)
    this.tail = work.catch(() => {})
    return work
  }

  onTouch(id: string, listener: () => void): () => void {
    let listeners = this.listeners.get(id)
    if (!listeners) {
      listeners = new Set()
      this.listeners.set(id, listeners)
    }
    listeners.add(listener)
    const current = listeners
    return () => {
      current.delete(listener)
      if (!current.size) this.listeners.delete(id)
    }
  }

  async settled(): Promise<void> {
    let tail: Promise<unknown>
    do {
      tail = this.tail
      await Promise.all([tail, ...this.held])
    } while (tail !== this.tail || this.held.size)
  }

  onChallenge(type: string, handler: ChallengeHandler): () => void {
    this.challenges.set(type, handler)
    return () => {
      if (this.challenges.get(type) === handler) this.challenges.delete(type)
    }
  }
}
