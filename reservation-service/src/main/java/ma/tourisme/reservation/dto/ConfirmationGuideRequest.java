package ma.tourisme.reservation.dto;

import java.time.LocalTime;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ConfirmationGuideRequest(
    @NotNull LocalTime heureDepart,
    @NotBlank @Size(max = 255) String lieuDepart
) {}