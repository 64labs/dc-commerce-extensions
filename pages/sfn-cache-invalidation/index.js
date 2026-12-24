import { useRef, useState } from 'react'
import {
  Box,
  Button,
  Container,
  Divider,
  Flex,
  FormControl,
  FormErrorMessage,
  FormLabel,
  Grid,
  Heading,
  Input,
  Select,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react'
import { CheckCircleIcon, WarningIcon } from '@chakra-ui/icons'
import { useCMS } from '../../cms'
import { getConfigurationProblems, getTargets, getUnknownOutcomeMessage, sendInvalidation } from '../../sfn/contract'
import { getPathError } from '../../sfn/path'

const GENERIC_ERROR = 'Something went wrong. Try again or contact support.'
// The storefront forgets a request after this time, so an older one can no longer take effect.
const UNKNOWN_OUTCOME_MS = 20 * 60 * 1000

const formatDetails = ({ requestId, site } = {}) => {
  const details = [requestId && `ID ${requestId}`, site && `site ${site}`].filter(Boolean).join(', ')
  return details && ` (${details})`
}

const Card = ({ id, title, children }) => (
  <Box as="section" h="full" bg="white" aria-labelledby={id}>
    <Heading as="h2" id={id} padding="15px" fontWeight="normal" fontSize="18px">
      {title}
    </Heading>
    <Divider />
    <Box padding="20px 30px">{children}</Box>
  </Box>
)

const Status = ({ isLoading, result }) => (
  <Flex align="center" gap={2} role="status">
    {isLoading && (
      <>
        <Spinner size="sm" label="" />
        <Text fontSize="xs" color="gray.600">
          Sending the request...
        </Text>
      </>
    )}
    {result && (
      <>
        {result.ok ? <CheckCircleIcon color="green" /> : <WarningIcon color="red" />}
        <Box fontSize="xs" color="gray.600" wordBreak="break-word">
          {result.earlierMessage && <Text marginBottom="6px">{result.earlierMessage}</Text>}
          <Text>{result.message}</Text>
        </Box>
      </>
    )}
  </Flex>
)

const InvalidationCard = ({ action, title, description, targets, hasPath, isLocked, runExclusive }) => {
  const [targetId, setTargetId] = useState('')
  const [path, setPath] = useState('')
  const [errors, setErrors] = useState({})
  const [isLoading, setIsLoading] = useState(false)
  const [result, setResult] = useState()
  // Last request that may or may not have been recorded. A later refusal proves neither.
  const unconfirmed = useRef()

  // Locked controls stay focusable: disabling the focused one would drop the keyboard focus.
  const lockedProps = isLocked && { 'aria-disabled': true }
  const headingId = `${action}-heading`

  const onChange = (setValue) => (e) => {
    if (isLocked) {
      return
    }
    setValue(e.target.value)
    setErrors({})
    setResult(undefined)
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    if (isLocked) {
      return
    }

    const target = targets.find(({ id }) => id === targetId)
    const trimmedPath = path.trim()
    const newErrors = {
      target: target ? undefined : 'Select a project target.',
      path: hasPath ? getPathError(trimmedPath) : undefined,
    }
    setErrors(newErrors)
    if (newErrors.target || newErrors.path) {
      return
    }

    await runExclusive(async () => {
      setResult(undefined)
      setIsLoading(true)
      try {
        const details = await sendInvalidation(target, { action, ...(hasPath && { path: trimmedPath }) })
        const { targetId: earlierTargetId, path: earlierPath } = unconfirmed.current || {}
        if (earlierTargetId === targetId && [earlierPath, '/*'].includes(trimmedPath)) {
          unconfirmed.current = undefined
        }
        setResult({
          ok: true,
          message: `Request accepted${formatDetails(details)}. The change can take several minutes to appear.`,
        })
      } catch (error) {
        const earlier = unconfirmed.current
        const message = `${error?.editorMessage || GENERIC_ERROR}${formatDetails(error)}`
        if (error?.isOutcomeUnknown) {
          unconfirmed.current = { targetId, path: trimmedPath, requestId: error.requestId, time: Date.now() }
          setResult({ ok: false, message })
        } else if (earlier?.targetId === targetId && Date.now() - earlier.time < UNKNOWN_OUTCOME_MS) {
          const { path: earlierPath, requestId } = earlier
          setResult({
            ok: false,
            earlierMessage: `Earlier request${earlierPath && ` for ${earlierPath}`}${formatDetails({
              requestId,
            })}: ${getUnknownOutcomeMessage(requestId)}`,
            message: `New request${formatDetails(error)}: ${error?.followUpMessage || GENERIC_ERROR}`,
          })
        } else {
          setResult({ ok: false, message })
        }
      } finally {
        setIsLoading(false)
      }
    })
  }

  return (
    <Card id={headingId} title={title}>
      <form onSubmit={onSubmit} noValidate>
        <Stack spacing="5">
          <Text fontSize="sm">{description}</Text>

          <FormControl id={`${action}-target`} isRequired isInvalid={!!errors.target}>
            <FormLabel fontSize="sm">Project target</FormLabel>
            <Select
              placeholder="Select project target"
              value={targetId}
              onChange={onChange(setTargetId)}
              aria-labelledby={`${action}-target-label ${headingId}`}
              {...lockedProps}
            >
              {targets.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
            <FormErrorMessage>{errors.target}</FormErrorMessage>
          </FormControl>

          {hasPath && (
            <FormControl id={`${action}-path`} isRequired isInvalid={!!errors.path} isReadOnly={isLocked}>
              <FormLabel fontSize="sm">URL path</FormLabel>
              <Input
                type="text"
                placeholder="Enter URL path to invalidate (eg. /best-sellers)"
                value={path}
                onChange={onChange(setPath)}
                {...lockedProps}
              />
              <FormErrorMessage>{errors.path}</FormErrorMessage>
            </FormControl>
          )}

          <Flex align="center" gap={4}>
            <Button
              id={`${action}-submit`}
              colorScheme="blue"
              type="submit"
              flexShrink={0}
              aria-labelledby={`${action}-submit ${headingId}`}
              {...lockedProps}
            >
              Create Invalidation
            </Button>
            <Status isLoading={isLoading} result={result} />
          </Flex>
        </Stack>
      </form>
    </Card>
  )
}

const Problems = ({ problems }) => (
  <Box as="ul" fontSize="sm" paddingLeft="20px" marginTop="10px">
    {problems.map((problem) => (
      <li key={problem}>{problem}</li>
    ))}
  </Box>
)

export default function SfnCacheInvalidation() {
  const cms = useCMS()
  const installationParams = cms?.params?.installation
  const targets = getTargets(installationParams)
  const problems = getConfigurationProblems(installationParams)

  // One request at a time across both cards: the ref blocks a second submit before React re-renders.
  const inFlight = useRef(false)
  const [isLocked, setIsLocked] = useState(false)

  const runExclusive = async (task) => {
    if (inFlight.current) {
      return
    }
    inFlight.current = true
    setIsLocked(true)
    try {
      await task()
    } finally {
      inFlight.current = false
      setIsLocked(false)
    }
  }

  const cardProps = { targets, isLocked, runExclusive }

  return (
    <Box as="main" bg="#f2f2f2" minHeight="100%">
      <Container maxW="1320px" paddingY="40px" paddingX="30px">
        <Heading as="h1" fontWeight="normal" fontSize="24px" marginBottom="24px">
          Storefront Next Cache Invalidation
        </Heading>

        {targets.length ? (
          <>
            <Text fontSize="sm" marginBottom="24px">
              Wait at least 10 seconds between two requests, whichever form you use. A request that is sent too soon is
              refused.
            </Text>
            <Grid templateColumns={{ base: '1fr', md: 'repeat(2, 1fr)' }} gap={8}>
              <InvalidationCard
                {...cardProps}
                action="content"
                title="Page Content Cache Invalidation"
                description={
                  'Use this after publishing changes, to refresh the content of a specific URL path or pattern. Only a ' +
                  'trailing * will work. For example, "/test/*" refreshes all the pages under the /test path, but not ' +
                  '/test itself: send that path separately. "/*" refreshes the whole site, including the menu, the ' +
                  'footer and the route map. After any smaller request, a new, renamed or removed URL also needs a ' +
                  'Menu / Routing invalidation.'
                }
                hasPath
              />
              <InvalidationCard
                {...cardProps}
                action="routing"
                title="Menu / Routing Cache Invalidation"
                description={
                  'Use this after changing the menu or footer, or after adding, renaming or removing a page URL. It ' +
                  'refreshes only the menu, the footer and the route map, not the page content.'
                }
              />
            </Grid>
            {!!problems.length && (
              <Box marginTop="24px">
                <Card id="problems-heading" title="Some settings need attention">
                  <Text fontSize="sm">Ask your administrator to check:</Text>
                  <Problems problems={problems} />
                </Card>
              </Box>
            )}
          </>
        ) : (
          <Card id="problems-heading" title="Extension not configured">
            <Text fontSize="sm">
              This extension has no Storefront Next target that can be used, so no request can be sent. Ask your
              administrator to check:
            </Text>
            <Problems problems={problems} />
          </Card>
        )}
      </Container>
    </Box>
  )
}
