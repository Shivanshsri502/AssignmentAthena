/**
 * Typed hooks for Redux. Use these instead of useDispatch/useSelector directly
 * so components stay consistent and we can add typing or middleware later if needed.
 */
import { useDispatch, useSelector } from 'react-redux'

/** Returns the Redux dispatch function for dispatching actions (e.g. login, fetchProjects). */
export const useAppDispatch = () => useDispatch()
/** Selects a slice of state from the store (e.g. useAppSelector(selectToken)). */
export const useAppSelector = useSelector
