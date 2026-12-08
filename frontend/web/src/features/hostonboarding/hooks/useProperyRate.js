import useFormStoreHostOnboarding from "../stores/formStoreHostOnboarding"

export const usePricing = () => {
  const pricing = useFormStoreHostOnboarding(
    (state) => state.accommodationDetails,
  )
  const updatePricing = useFormStoreHostOnboarding(
    (state) => state.updatePricing,
  )
  const calculateServiceFee = useFormStoreHostOnboarding(
    (state) => state.calculateServiceFee,
  )

  const setBookingType = useFormStoreHostOnboarding(
    (state) => state.setBookingType,
  )

  return { pricing, updatePricing, calculateServiceFee, setBookingType }
}
