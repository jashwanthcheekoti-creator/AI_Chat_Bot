import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const OTP_LENGTH = 6
const RESEND_COOLDOWN_SECONDS = 30

/**
 * Passwordless Email OTP authentication screen styled to match NEXUS AI.
 * Step 1: Email entry (supabase.auth.signInWithOtp)
 * Step 2: 6-digit numeric OTP verification (supabase.auth.verifyOtp)
 */
export function AuthScreen() {
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [resendCooldown, setResendCooldown] = useState(0)

  useEffect(() => {
    if (resendCooldown <= 0) return undefined
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldown])

  const sendOtpCode = async (targetEmail) => {
    const trimmedEmail = targetEmail.trim().toLowerCase()
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.')
      return false
    }

    setErrorMessage('')
    setStatusMessage('')
    setIsSubmitting(true)

    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: trimmedEmail,
        options: {
          shouldCreateUser: true,
        },
      })

      if (error) {
        setErrorMessage(
          error.message || 'Unable to send OTP right now. Please try again.',
        )
        return false
      }

      setEmail(trimmedEmail)
      setOtp('')
      setStep('otp')
      setResendCooldown(RESEND_COOLDOWN_SECONDS)
      setStatusMessage(
        `We sent an ${OTP_LENGTH}-digit verification code to ${trimmedEmail}.`,
      )
      return true
    } catch {
      setErrorMessage(
        'Network error while sending the OTP. Please check your connection and try again.',
      )
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleEmailSubmit = async (event) => {
    event.preventDefault()
    if (isSubmitting) return
    await sendOtpCode(email)
  }

  const handleResendOtp = async () => {
    if (isSubmitting || resendCooldown > 0) return
    await sendOtpCode(email)
  }

  const handleOtpChange = (event) => {
    const digitsOnly = event.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH)
    setOtp(digitsOnly)
    if (errorMessage) setErrorMessage('')
  }

  const handleVerifySubmit = async (event) => {
    event.preventDefault()
    if (isSubmitting) return

    if (otp.length !== OTP_LENGTH) {
      setErrorMessage(`Please enter the ${OTP_LENGTH}-digit code from your email.`)
      return
    }

    setErrorMessage('')
    setStatusMessage('')
    setIsSubmitting(true)

    try {
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: otp,
        type: 'email',
      })

      if (error) {
        const lowerMsg = (error.message || '').toLowerCase()
        if (lowerMsg.includes('expired')) {
          setErrorMessage(
            'This verification code has expired. Please request a new OTP.',
          )
        } else if (lowerMsg.includes('invalid') || lowerMsg.includes('token')) {
          setErrorMessage(
            'Invalid verification code. Please check the digits and try again.',
          )
        } else {
          setErrorMessage(
            error.message || 'Verification failed. Please try again.',
          )
        }
        return
      }

      setStatusMessage('Verified. Opening your NEXUS AI workspace...')
    } catch {
      setErrorMessage(
        'Network error while verifying the code. Please check your connection and try again.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleChangeEmail = () => {
    if (isSubmitting) return
    setStep('email')
    setOtp('')
    setErrorMessage('')
    setStatusMessage('')
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#020611] text-[#f2f6ff] flex items-center justify-center px-4">
      {/* Subtle ambient glow matching the NEXUS AI palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(18, 217, 245, 0.11) 0%, rgba(112, 43, 222, 0.08) 32%, rgba(2, 6, 17, 0) 68%)',
        }}
      />

      <div className="relative z-10 w-full max-w-[400px] rounded-2xl border border-slate-800/80 bg-[#050d20]/95 p-7 shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-sm">
        {/* Branding */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="flex items-center gap-2 mb-3">
            <span className="h-2.5 w-2.5 rounded-full bg-[#12d9f5] shadow-[0_0_12px_#12d9f5]" />
            <span className="text-base font-semibold tracking-[0.18em] text-[#f2f6ff]">
              NEXUS AI
            </span>
          </div>
          <h1 className="text-xl font-semibold text-[#f2f6ff] tracking-tight">
            {step === 'email' ? 'Sign in to your workspace' : 'Enter verification code'}
          </h1>
          <p className="mt-1.5 text-xs text-[#8d9bb5] leading-relaxed">
            {step === 'email'
              ? 'We will email you a one-time passcode. No password required.'
              : `Enter the ${OTP_LENGTH}-digit code sent to ${email}.`}
          </p>
        </div>

        {/* Feedback messages */}
        {statusMessage && (
          <div
            role="status"
            className="mb-4 rounded-lg border border-[#12d9f5]/35 bg-[#092136]/75 px-3 py-2 text-xs text-[#d8f7ff]"
          >
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        {step === 'email' ? (
          <form onSubmit={handleEmailSubmit} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="auth-email"
                className="text-xs font-medium text-[#c8d4eb]"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                autoFocus
                required
                disabled={isSubmitting}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (errorMessage) setErrorMessage('')
                }}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-slate-700/60 bg-[#071225] px-3.5 py-2.5 text-sm text-[#f2f6ff] placeholder:text-[#6b7a99] transition-colors focus:border-[#12d9f5]/65 focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/40 disabled:opacity-60"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-xl border border-[#12d9f5]/45 bg-[#092136] px-4 py-2.5 text-sm font-medium text-[#d8f7ff] transition-colors hover:border-[#12d9f5]/75 hover:bg-[#0d2c47] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/60 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? 'Sending OTP...' : 'Send OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifySubmit} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="auth-otp"
                className="text-xs font-medium text-[#c8d4eb]"
              >
                {OTP_LENGTH}-digit OTP
              </label>
              <input
                id="auth-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={OTP_LENGTH}
                disabled={isSubmitting}
                value={otp}
                onChange={handleOtpChange}
                placeholder="000000"
                className="w-full rounded-xl border border-slate-700/60 bg-[#071225] px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.35em] text-[#f2f6ff] placeholder:text-[#6b7a99]/60 transition-colors focus:border-[#12d9f5]/65 focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/40 disabled:opacity-60"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || otp.length !== OTP_LENGTH}
              className="w-full rounded-xl border border-[#12d9f5]/45 bg-[#092136] px-4 py-2.5 text-sm font-medium text-[#d8f7ff] transition-colors hover:border-[#12d9f5]/75 hover:bg-[#0d2c47] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/60 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? 'Verifying...' : 'Verify OTP'}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={handleChangeEmail}
                disabled={isSubmitting}
                className="text-[#8d9bb5] hover:text-[#f2f6ff] transition-colors disabled:opacity-50 cursor-pointer"
              >
                Change email
              </button>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={isSubmitting || resendCooldown > 0}
                className="text-[#12d9f5] hover:text-[#7deaff] transition-colors disabled:text-[#6b7a99] disabled:cursor-not-allowed cursor-pointer"
              >
                {resendCooldown > 0
                  ? `Resend in ${resendCooldown}s`
                  : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

export default AuthScreen
